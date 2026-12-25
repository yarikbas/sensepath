# ADR-0012: A device is paired by the network it is in, without a code

Status: accepted (2026-12-25)

## Context
A blind person had to hear a 6-digit code on the website and type it on the device. The owner of the product wants it to work like a
printer: both are in one network, a button is pressed on the device, and the website sees it. A page opened over HTTPS may neither
search the local network nor call a device in it, and the device has no certificate a browser would trust.

## Decision
The device tells the `devices` service that it is visible, for 3 minutes. The website asks the service for visible devices, and the
service returns those that called from the same public address (IPv6: the same /64). The person picks one; the secret the device got
when it became visible becomes its token, so the service never keeps the secret itself.

Many people may share an address (a mobile operator, a dormitory). So:
- nothing is visible without a press on the device, and only for 3 minutes;
- names of the devices visible in one network differ, and the device says its own aloud;
- the device says when it has been paired, so a person whose device was taken by somebody else hears it and can pair it again.

## Consequences
- The browser and the device have to use one connection: not mobile data on the phone, not a VPN in one of them.
- If the ingress hid the addresses of visitors, everybody would see every visible device. `deploy/azure/check.sh` checks that it does not.
- A cable will be another way to pair, not a replacement.
