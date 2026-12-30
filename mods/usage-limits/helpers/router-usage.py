"""Read local dashboard quota windows without exporting credentials or session cookies."""
import hashlib
import http.cookiejar
import json
import math
import os
import re
import subprocess
import time
import urllib.error
import urllib.request

ROOT = 'http://127.0.0.1:20128'
LISTEN_ADDRESS = '127.0.0.1:20128'
MAX_RESPONSE_BYTES = 8 * 1024 * 1024

KNOWN_PROVIDERS = {'agy', 'antigravity', 'claude', 'codex', 'opencode', 'opencode-go', 'gemini', 'copilot', 'kiro', 'qwen', 'cursor', 'kimi', 'minimax'}
KNOWN_WINDOWS = {'session', 'weekly', 'monthly', '5-hour', '5-Hour', 'Weekly', 'Monthly',
                 'review_session', 'review_weekly', 'spark_session', 'spark_weekly'}
AGY_WINDOWS = {'gemini_session', 'gemini_weekly', 'gemini_argon_session', 'gemini_argon_weekly',
               'claude_gpt_session', 'claude_gpt_weekly', 'gemini-3.1-flash-image'}
RESET_AT = re.compile(r'\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?(?:Z|[+-]\d\d:\d\d)')


def finite(value):
    return type(value) in (int, float) and -1e18 <= value <= 1e18 and math.isfinite(value)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def has_quota(window):
    if not isinstance(window, dict) or window.get('unlimited') is True:
        return False
    ratio = window.get('remainingPercentage')
    if finite(ratio):
        return 0 <= ratio <= 100
    total = window.get('total')
    if not finite(total) or total <= 0:
        return False
    amount = window.get('remaining')
    if not finite(amount):
        amount = window.get('used')
    return finite(amount) and 0 <= amount <= total


def quota_key(provider, key, quotas, index):
    if provider in ('agy', 'antigravity'):
        if key in AGY_WINDOWS:
            return key
        # A usable session group replaces its per-model rows, not a weekly-only reading.
        if key.startswith('gemini-') and 'image' not in key:
            group = 'gemini_argon' if 'argon' in key else 'gemini'
            if has_quota(quotas.get(f'{group}_session')):
                return None
        if key.startswith('claude-') and has_quota(quotas.get('claude_gpt_session')):
            return None
    return key if key in KNOWN_WINDOWS else f'window_{index}'

def quota_accounts(connections, request):
    accounts, seen, labels = [], set(), {}
    stopped = None
    stop_status = None
    # Keep the batch bounded even when connections are slow or numerous.
    deadline = time.monotonic() + 55
    for row in connections:
        if not isinstance(row, dict) or row.get('isActive') is not True:
            continue
        provider, cid = row.get('provider'), row.get('id')
        if not isinstance(provider, str) or not isinstance(cid, str) or not re.fullmatch(r'[A-Za-z0-9_-]{1,96}', cid) or cid in seen:
            continue
        if provider == 'openai-compatible' or provider.startswith('openai-compatible-'):
            continue
        seen.add(cid)
        label_provider = 'agy' if provider == 'antigravity' else provider
        labels[label_provider] = labels.get(label_provider, 0) + 1
        account = {'provider': provider if provider in KNOWN_PROVIDERS else 'other', 'slot': labels[label_provider],
                   'key': hashlib.sha256(cid.encode()).hexdigest()[:24], 'quotas': {}}
        accounts.append(account)
        if stopped or time.monotonic() >= deadline:
            account['error'] = stopped or 'Refresh time limit reached'
            continue
        try:
            reply = request('/api/usage/' + cid)
        except urllib.error.HTTPError as err:
            account['error'] = f'Quota unavailable (HTTP {err.code})'
            if err.code in (401, 429):
                stop_status = err.code
                stopped = f'Refresh paused (HTTP {err.code})'
        except (OSError, ValueError):
            account['error'] = 'Quota unavailable'
        else:
            quotas = reply.get('quotas') if isinstance(reply, dict) else None
            if isinstance(quotas, dict) and quotas:
                # Keep only the numeric window fields needed by the cards.
                account['quotas'] = {
                    label: {field: value for field, value in window.items() if (
                        field in ('used', 'remaining', 'total', 'remainingPercentage') and finite(value)
                        or field == 'resetAt' and (finite(value) or isinstance(value, str) and bool(RESET_AT.fullmatch(value)))
                        or field == 'unlimited' and type(value) is bool
                    )}
                    for index, (key, window) in enumerate(quotas.items(), 1) if isinstance(window, dict)
                    if (label := quota_key(provider, key, quotas, index)) is not None
                }
                if account['quotas']:
                    account['observedAt'] = int(time.time())
            elif not isinstance(reply, dict) or reply.get('error') or reply.get('message'):
                account['error'] = 'Quota unavailable'
    if accounts and all('error' in account for account in accounts):
        return {'error': stopped or 'Could not refresh quota for any active 9router connection.', 'status': stop_status}
    return {'at': int(time.time()), 'accounts': accounts, **({'warning': stopped, 'status': stop_status} if stopped else {})}

def local_listener():
    # A guard against misconfiguration, not proof of the server's identity.
    try:
        result = subprocess.run(['/usr/sbin/lsof', '-nP', '-iTCP:20128', '-sTCP:LISTEN', '-Fpun'],
                                capture_output=True, text=True, timeout=3, check=True)
    except (OSError, subprocess.SubprocessError):
        return None
    fields = result.stdout.splitlines()
    pids = [line[1:] for line in fields if line.startswith('p')]
    users = [line[1:] for line in fields if line.startswith('u')]
    addresses = [line[1:] for line in fields if line.startswith('n')]
    if len(pids) == 1 and pids[0].isdigit() and users == [str(os.getuid())] and addresses == [LISTEN_ADDRESS]:
        return pids[0]
    return None


def read_usage():
    listener = local_listener()
    if listener is None:
        return {'error': '9router must listen only on 127.0.0.1:20128 as the current user.'}
    jar = http.cookiejar.CookieJar()
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect(),
                                        urllib.request.HTTPCookieProcessor(jar))

    def request(path, data=None):
        headers = {'Accept': 'application/json'}
        if data is not None:
            headers['Content-Type'] = 'application/json'
        with opener.open(urllib.request.Request(ROOT + path, data=data, headers=headers), timeout=5) as response:
            payload = response.read(MAX_RESPONSE_BYTES + 1)
            if response.headers.get_content_type() != 'application/json' or len(payload) > MAX_RESPONSE_BYTES:
                raise ValueError('Unexpected dashboard response')
            return json.loads(payload)

    try:
        health = request('/api/health')
        if not isinstance(health, dict) or health.get('ok') is not True:
            return {'error': 'Local 9router health check failed.'}
        try:
            result = subprocess.run(['/usr/bin/security', 'find-generic-password', '-s', 'herdr-9router-dashboard',
                                     '-a', '9router-local', '-w'], capture_output=True, check=True, timeout=15)
        except (OSError, subprocess.SubprocessError):
            return {'error': 'Could not access the 9router dashboard item in Keychain.'}
        if local_listener() != listener:
            return {'error': 'The local 9router listener changed; login was not attempted.'}
        password = result.stdout.removesuffix(b'\n').decode()
        if not password:
            return {'error': '9router dashboard password is unavailable in Keychain.'}
        login = request('/api/auth/login', json.dumps({'password': password}).encode())
        del password, result
        if login.get('success') is not True or not any(c.name == 'auth_token' for c in jar):
            return {'error': '9router dashboard did not issue a session.'}
        connections = request('/api/providers').get('connections')
        if not isinstance(connections, list):
            return {'error': 'This 9router version returned an unsupported connections format.'}
        return quota_accounts(connections, request)
    except urllib.error.HTTPError as err:
        return {'error': f'9router dashboard returned HTTP {err.code}. No retry was attempted.', 'status': err.code}
    except (OSError, ValueError, AttributeError, TypeError):
        return {'error': 'Local 9router dashboard or usage data is unavailable.'}
    finally:
        jar.clear()


if __name__ == '__main__':
    print(json.dumps(read_usage()))
