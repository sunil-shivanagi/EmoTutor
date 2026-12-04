"""Bounded, process-local cache for successful visual service results."""
from collections import OrderedDict
from concurrent.futures import Future
from functools import wraps
from hashlib import sha256
from inspect import signature
import json
from threading import RLock, get_ident
from time import monotonic


def cached_visual(*, ttl, max_entries, max_bytes, accept):
    """Cache exact JSON-compatible arguments; never cache exceptions or failures."""
    def decorate(fn):
        sig = signature(fn)
        entries = OrderedDict()
        lock = RLock()
        total = 0
        pending = {}

        @wraps(fn)
        def wrapped(*args, **kwargs):
            nonlocal total
            bound = sig.bind(*args, **kwargs)
            bound.apply_defaults()
            try:
                payload = json.dumps(bound.arguments, sort_keys=True,
                                     ensure_ascii=True, separators=(',', ':'), allow_nan=False)
                key = sha256(payload.encode('utf-8')).digest()
                del payload
            except (TypeError, ValueError):
                return fn(*args, **kwargs)
            with lock:
                now = monotonic()
                for old in list(entries):
                    if entries[old][0] <= now:
                        total -= len(entries.pop(old)[1])
                if key in entries:
                    entries.move_to_end(key)
                    print(f'VISUAL CACHE HIT: {fn.__name__}', flush=True)
                    return json.loads(entries[key][1])
                flight = pending.get(key)
                if flight is None:
                    future = Future()
                    pending[key] = (future, get_ident())
                    owner = True
                else:
                    future, thread_id = flight
                    if thread_id == get_ident():
                        raise RuntimeError("Recursive identical visual request")
                    owner = False
            if not owner:
                print(f'VISUAL REQUEST JOIN: {fn.__name__}', flush=True)
                # Do not launch a duplicate if the owner is slow.
                return json.loads(future.result(timeout=90))
            print(f'VISUAL CACHE MISS: {fn.__name__}', flush=True)
            try:
                result = fn(*args, **kwargs)
                data = json.dumps(result, ensure_ascii=True, separators=(',', ':'),
                                  allow_nan=False).encode('utf-8')
                if accept(result) and len(data) <= max_bytes:
                    with lock:
                        previous = entries.pop(key, None)
                        if previous:
                            total -= len(previous[1])
                        while entries and (len(entries) >= max_entries or total + len(data) > max_bytes):
                            total -= len(entries.popitem(last=False)[1][1])
                        entries[key] = (monotonic() + ttl, data)
                        total += len(data)
                future.set_result(data)
                return result
            except BaseException as exc:
                future.set_exception(exc)
                raise
            finally:
                with lock:
                    pending.pop(key, None)
        return wrapped
    return decorate
