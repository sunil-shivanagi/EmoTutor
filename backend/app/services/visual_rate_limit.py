"""Process-local, model-specific cooldowns for visual Groq calls."""
import re
import time
from threading import RLock
from groq import RateLimitError

_lock = RLock()
_blocked = {}


def _delay(exc):
    message = str(exc)
    match = re.search(r'try again in\s+((?:[0-9.]+\s*[hms]\s*)+)', message, re.I)
    if match:
        return sum(float(n) * {'h':3600,'m':60,'s':1}[u.lower()]
                   for n,u in re.findall(r'([0-9.]+)\s*([hms])', match.group(1), re.I)) + 0.25
    return 60.0


def complete(client, **kwargs):
    model = kwargs.get('model', '')
    with _lock:
        blocked = _blocked.get(model)
        if blocked and blocked[0] > time.monotonic():
            print(f'VISUAL MODEL COOLDOWN: {model}; {blocked[0]-time.monotonic():.1f}s remaining', flush=True)
            raise blocked[1]
        _blocked.pop(model, None)
    try:
        return client.chat.completions.create(**kwargs)
    except RateLimitError as exc:
        if 'request too large' in str(exc).lower():
            raise
        delay = _delay(exc)
        with _lock:
            _blocked[model] = (time.monotonic() + delay, exc)
        print(f'VISUAL MODEL COOLDOWN SET: {model}; {delay:.1f}s', flush=True)
        raise
