#!/usr/bin/env python3
"""Virtual mouse/keyboard for Link our PAIN malus effects.

Only injects events requested on stdin; it never reads physical devices.
The devices disappear as soon as stdin closes.
Commands: "m dx dy", "w n", "c right|left", "k caps".
"""
import fcntl
import os
import struct
import sys
import time

UI_SET_EVBIT = 0x40045564
UI_SET_KEYBIT = 0x40045565
UI_SET_RELBIT = 0x40045566
UI_DEV_CREATE = 0x5501
UI_DEV_DESTROY = 0x5502
EV_SYN, EV_KEY, EV_REL = 0, 1, 2
REL_X, REL_Y, REL_WHEEL = 0, 1, 8
BTN_LEFT, BTN_RIGHT, BTN_MIDDLE = 0x110, 0x111, 0x112
KEY_CAPSLOCK = 58


def create(name, keys, rels):
    fd = os.open('/dev/uinput', os.O_WRONLY | os.O_NONBLOCK)
    fcntl.ioctl(fd, UI_SET_EVBIT, EV_KEY)
    for key in keys:
        fcntl.ioctl(fd, UI_SET_KEYBIT, key)
    if rels:
        fcntl.ioctl(fd, UI_SET_EVBIT, EV_REL)
        for rel in rels:
            fcntl.ioctl(fd, UI_SET_RELBIT, rel)
    os.write(fd, struct.pack('80sHHHHi', name.encode(), 0x06, 0x1209, 0x7a1, 1, 0) + bytes(1024))
    fcntl.ioctl(fd, UI_DEV_CREATE)
    return fd


def emit(fd, *events):
    data = b''.join(struct.pack('llHHi', 0, 0, t, c, v) for t, c, v in events)
    os.write(fd, data + struct.pack('llHHi', 0, 0, EV_SYN, 0, 0))


def tap(fd, key):
    emit(fd, (EV_KEY, key, 1))
    time.sleep(0.03)
    emit(fd, (EV_KEY, key, 0))


def main():
    try:
        mouse = create('link-our-pain-mouse', [BTN_LEFT, BTN_RIGHT, BTN_MIDDLE], [REL_X, REL_Y, REL_WHEEL])
        keyboard = create('link-our-pain-keys', [KEY_CAPSLOCK], [])
    except OSError as err:
        print('error', err, flush=True)
        return 1
    time.sleep(0.4)
    print('ready', flush=True)
    try:
        for line in sys.stdin:
            parts = line.split()
            if not parts:
                continue
            try:
                if parts[0] == 'm':
                    emit(mouse, (EV_REL, REL_X, int(parts[1])), (EV_REL, REL_Y, int(parts[2])))
                elif parts[0] == 'w':
                    emit(mouse, (EV_REL, REL_WHEEL, max(-10, min(10, int(parts[1])))))
                elif parts[0] == 'c' and parts[1] == 'right':
                    tap(mouse, BTN_RIGHT)
                elif parts[0] == 'k' and parts[1] == 'caps':
                    tap(keyboard, KEY_CAPSLOCK)
            except (IndexError, ValueError):
                pass
    finally:
        for fd in (mouse, keyboard):
            fcntl.ioctl(fd, UI_DEV_DESTROY)
            os.close(fd)
    return 0


if __name__ == '__main__':
    sys.exit(main())
