#!/usr/bin/env python3
"""
Download new COROS activities as FIT files into coros-exports/, so Running HQ
imports them automatically.

Uses the same (unofficial, undocumented) API that the COROS Training Hub
website uses. COROS can change it at any time; if downloads stop working,
check for an update to this script or fall back to manual export.

Standard library only: needs Python 3.8+ and nothing else.

    python tools/coros_sync.py --setup              # once: sign in and save settings
    python tools/coros_sync.py                      # download new runs
    python tools/coros_sync.py --days 365           # backfill the last year
    python tools/coros_sync.py --install-schedule   # Windows: run every hour

Settings live in coros-sync.json at the repo root (git-ignored). Your password
itself is not saved; the file keeps the MD5 hash that the COROS login expects.
That hash still signs in to your account, so keep the file private.
"""
import argparse
import datetime as dt
import getpass
import hashlib
import json
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CONFIG_PATH = os.path.join(ROOT, "coros-sync.json")
DEFAULT_OUT = os.path.join(ROOT, "coros-exports")
STATE_NAME = ".coros-sync-state.json"
LOG_NAME = "coros-sync.log"
TASK_NAME = "Running HQ COROS sync"

REGIONS = {
    "us": "https://teamapi.coros.com",
    "eu": "https://teameuapi.coros.com",
    "cn": "https://teamcnapi.coros.com",
}
RUN_SPORTS = [100, 101, 102, 103]  # outdoor, indoor (treadmill), trail, track
FIT = "4"  # fileType code for .fit
FIRST_RUN_DAYS = 30
OVERLAP_DAYS = 3  # re-check a few days back in case a watch synced late
PAGE_SIZE = 100
USER_AGENT = "Mozilla/5.0 (Running HQ coros_sync.py)"


class CorosError(Exception):
    pass


def log(msg, quiet=False, out_dir=None):
    line = f"{dt.datetime.now():%Y-%m-%d %H:%M:%S}  {msg}"
    if not quiet:
        print(msg)
    if out_dir:
        try:
            with open(os.path.join(out_dir, LOG_NAME), "a", encoding="utf-8") as f:
                f.write(line + "\n")
        except OSError:
            pass


# ---------------------------------------------------------------- settings

def load_json(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        return default


def save_json(path, data):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2)
    os.replace(tmp, path)


def load_config():
    cfg = load_json(CONFIG_PATH, None)
    if not cfg or not cfg.get("email") or not cfg.get("pwd_md5"):
        raise CorosError("No COROS settings yet. Run:  python tools/coros_sync.py --setup")
    cfg.setdefault("api_url", REGIONS["us"])
    cfg.setdefault("out_dir", DEFAULT_OUT)
    cfg.setdefault("sports", RUN_SPORTS)
    return cfg


# ---------------------------------------------------------------- HTTP

def http(method, url, *, body=None, headers=None, raw=False, tries=4):
    data = json.dumps(body).encode() if body is not None else None
    hdrs = {"User-Agent": USER_AGENT, "Accept": "application/json"}
    if body is not None:
        hdrs["Content-Type"] = "application/json"
    hdrs.update(headers or {})
    delay = 5
    for attempt in range(tries):
        req = urllib.request.Request(url, data=data, headers=hdrs, method=method)
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                payload = resp.read()
            return payload if raw else json.loads(payload)
        except urllib.error.HTTPError as e:
            if e.code in (429, 500, 502, 503, 504) and attempt < tries - 1:
                time.sleep(delay)
                delay *= 3
                continue
            raise CorosError(f"COROS answered HTTP {e.code} for {urllib.parse.urlsplit(url).path}")
        except (urllib.error.URLError, TimeoutError) as e:
            if attempt < tries - 1:
                time.sleep(delay)
                delay *= 3
                continue
            raise CorosError(f"Couldn't reach COROS: {getattr(e, 'reason', e)}")


def check(resp, what):
    if not isinstance(resp, dict) or resp.get("result") != "0000":
        msg = resp.get("message") if isinstance(resp, dict) else None
        raise CorosError(f"{what} failed: {msg or 'unexpected answer from COROS'}")
    return resp.get("data") or {}


class Coros:
    def __init__(self, api_url, email, pwd_md5):
        self.api = api_url.rstrip("/")
        self.email = email
        self.pwd_md5 = pwd_md5
        self.token = None

    def login(self):
        resp = http("POST", self.api + "/account/login",
                    body={"account": self.email, "accountType": 2, "pwd": self.pwd_md5})
        if isinstance(resp, dict) and resp.get("result") != "0000":
            raise CorosError(f"COROS sign-in failed: {resp.get('message') or 'check your email and password'}"
                             " (run --setup again if you changed your password or region)")
        self.token = check(resp, "Sign-in")["accessToken"]

    def _get(self, path, params, what):
        url = f"{self.api}{path}?{urllib.parse.urlencode(params)}"
        return check(http("GET", url, headers={"accessToken": self.token}), what)

    def activities(self, start, end, sports):
        """All activities between two dates (inclusive), newest first."""
        page, out = 1, []
        while True:
            data = self._get("/activity/query", {
                "size": PAGE_SIZE, "pageNumber": page,
                "startDay": start.strftime("%Y%m%d"), "endDay": end.strftime("%Y%m%d"),
                "modeList": ",".join(str(s) for s in sports),
            }, "Listing activities")
            out.extend(data.get("dataList") or [])
            if page >= (data.get("totalPage") or 0):
                return out
            page += 1
            time.sleep(0.5)

    def fit_url(self, label_id, sport_type):
        q = urllib.parse.urlencode({"labelId": label_id, "sportType": sport_type, "fileType": FIT})
        resp = http("POST", f"{self.api}/activity/detail/download?{q}", headers={"accessToken": self.token})
        return check(resp, "Getting a download link")["fileUrl"]


# ---------------------------------------------------------------- sync

def file_name(act):
    day = str(act.get("date") or "")
    day = f"{day[:4]}-{day[4:6]}-{day[6:8]}" if len(day) == 8 else "undated"
    name = re.sub(r"[^\w\- ]+", "", act.get("name") or "").strip().replace(" ", "-")[:40]
    return f"{day}_{name + '_' if name else ''}{act['labelId']}.fit"


def sync(days=None, quiet=False):
    cfg = load_config()
    out_dir = cfg["out_dir"]
    os.makedirs(out_dir, exist_ok=True)
    state_path = os.path.join(out_dir, STATE_NAME)
    state = load_json(state_path, {"downloaded": {}, "last_sync": None})

    today = dt.date.today()
    if days:
        start = today - dt.timedelta(days=days)
    elif state.get("last_sync"):
        start = dt.date.fromisoformat(state["last_sync"][:10]) - dt.timedelta(days=OVERLAP_DAYS)
    else:
        start = today - dt.timedelta(days=FIRST_RUN_DAYS)

    api = Coros(cfg["api_url"], cfg["email"], cfg["pwd_md5"])
    api.login()
    acts = api.activities(start, today, cfg["sports"])
    have = state["downloaded"]
    new = [a for a in acts if a.get("labelId") and a["labelId"] not in have]

    got, failed = 0, 0
    for act in reversed(new):  # oldest first
        name = file_name(act)
        path = os.path.join(out_dir, name)
        try:
            if not os.path.exists(path):
                blob = http("GET", api.fit_url(act["labelId"], act["sportType"]), raw=True)
                if blob[8:12] != b".FIT":
                    raise CorosError("the download wasn't a FIT file")
                with open(path + ".part", "wb") as f:
                    f.write(blob)
                os.replace(path + ".part", path)
                got += 1
            have[act["labelId"]] = name
            save_json(state_path, state)  # keep progress if a later download fails
        except CorosError as e:
            failed += 1
            log(f"Skipped {name}: {e}", quiet, out_dir)
        time.sleep(1)

    state["last_sync"] = dt.datetime.now().isoformat(timespec="seconds")
    save_json(state_path, state)
    summary = f"{got} new {'activity' if got == 1 else 'activities'} downloaded" + \
              (f", {failed} failed (will retry next time)" if failed else "") + \
              f" (checked {start:%b %d} to today, folder: {out_dir})"
    log(summary, quiet, out_dir)
    return 1 if failed and not got else 0


# ---------------------------------------------------------------- setup

def setup():
    print("Sign in to COROS. Your password is not saved; only the hash the COROS login uses.\n")
    old = load_json(CONFIG_PATH, {}) or {}
    hint = f" [{old['email']}]" if old.get("email") else ""
    email = input(f"COROS email{hint}: ").strip() or old.get("email", "")
    if not email:
        raise CorosError("An email is needed")
    pwd = getpass.getpass("COROS password: ")
    region = (input("Account region: us, eu or cn [us]: ").strip().lower() or "us")
    if region not in REGIONS:
        raise CorosError("Region must be us, eu or cn")
    out_dir = input(f"Folder for FIT files [{old.get('out_dir', DEFAULT_OUT)}]: ").strip() or old.get("out_dir", DEFAULT_OUT)
    all_sports = input("Download runs only? [Y/n]: ").strip().lower().startswith("n")

    cfg = {
        "email": email,
        "pwd_md5": hashlib.md5(pwd.encode("utf-8")).hexdigest(),
        "api_url": REGIONS[region],
        "out_dir": os.path.abspath(out_dir),
        "sports": [65535] if all_sports else RUN_SPORTS,
    }
    api = Coros(cfg["api_url"], email, cfg["pwd_md5"])
    api.login()
    save_json(CONFIG_PATH, cfg)
    if os.name != "nt":
        os.chmod(CONFIG_PATH, 0o600)
    print(f"\nSigned in. Settings saved to {CONFIG_PATH}")
    print("Next: python tools/coros_sync.py   (add --days 365 to fetch older runs)")


def install_schedule(hours):
    if os.name != "nt":
        raise CorosError("--install-schedule is for Windows. On Mac or Linux, add this to crontab -e:\n"
                         f"  0 * * * * {sys.executable} {os.path.abspath(__file__)} --quiet")
    exe = sys.executable
    w = os.path.join(os.path.dirname(exe), "pythonw.exe")  # no console window
    if os.path.exists(w):
        exe = w
    cmd = f'"{exe}" "{os.path.abspath(__file__)}" --quiet'
    subprocess.run(["schtasks", "/Create", "/F", "/TN", TASK_NAME, "/SC", "HOURLY",
                    "/MO", str(hours), "/TR", cmd], check=True)
    print(f'Scheduled "{TASK_NAME}" every {hours} hour(s). Remove it with:  python tools/coros_sync.py --remove-schedule')


def remove_schedule():
    subprocess.run(["schtasks", "/Delete", "/F", "/TN", TASK_NAME], check=True)
    print(f'Removed "{TASK_NAME}".')


def main():
    p = argparse.ArgumentParser(description="Download new COROS activities as FIT files for Running HQ.")
    p.add_argument("--setup", action="store_true", help="sign in and save settings")
    p.add_argument("--days", type=int, help="look this many days back (for a backfill)")
    p.add_argument("--quiet", action="store_true", help="only write to coros-sync.log (for scheduled runs)")
    p.add_argument("--install-schedule", action="store_true", help="Windows: run automatically")
    p.add_argument("--every", type=int, default=1, metavar="HOURS", help="with --install-schedule (default 1)")
    p.add_argument("--remove-schedule", action="store_true", help="Windows: stop running automatically")
    a = p.parse_args()
    try:
        if a.setup:
            return setup()
        if a.install_schedule:
            return install_schedule(a.every)
        if a.remove_schedule:
            return remove_schedule()
        return sync(days=a.days, quiet=a.quiet)
    except CorosError as e:
        out = load_json(CONFIG_PATH, {}) or {}
        log(f"Error: {e}", a.quiet, out.get("out_dir") if os.path.isdir(out.get("out_dir", "")) else None)
        return 2
    except KeyboardInterrupt:
        return 130


if __name__ == "__main__":
    sys.exit(main() or 0)
