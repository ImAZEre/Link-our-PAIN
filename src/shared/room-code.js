'use strict';

const { DEFAULT_PORT } = require('./constants');

// Crockford base32: no I, L, O or U, so codes are easy to read aloud.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const PORT_RANGE = 16;

function parseIpv4(ip) {
  const parts = String(ip).split('.');
  if (parts.length !== 4) return null;
  const bytes = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : NaN));
  return bytes.every((b) => b >= 0 && b <= 255) ? bytes : null;
}

function checksum(bytes) {
  let c = 0x5a;
  for (const b of bytes) {
    c = (c ^ b) & 0xff;
    for (let i = 0; i < 8; i += 1) c = c & 0x80 ? ((c << 1) ^ 0x07) & 0xff : (c << 1) & 0xff;
  }
  return (c ^ (c >> 4)) & 0x0f;
}

function format(body) {
  return `PAIN-${body.slice(0, 4)}-${body.slice(4)}`;
}

// 40 bits: IPv4 (32) + port offset (4) + checksum (4) = 8 characters.
function encodeRoomCode(ip, port) {
  const bytes = parseIpv4(ip);
  const offset = port - DEFAULT_PORT;
  if (!bytes || offset < 0 || offset >= PORT_RANGE) return null;
  const last = (offset << 4) | checksum([...bytes, offset]);
  let value = 0n;
  for (const b of [...bytes, last]) value = (value << 8n) | BigInt(b);
  let body = '';
  for (let i = 7; i >= 0; i -= 1) body += ALPHABET[Number((value >> BigInt(i * 5)) & 31n)];
  return format(body);
}

function decodeRoomCode(input) {
  let body = String(input || '').toUpperCase().replace(/[\s_-]/g, '');
  if (body.length === 12 && body.startsWith('PAIN')) body = body.slice(4);
  if (body.length !== 8) return null;
  body = body.replace(/O/g, '0').replace(/[IL]/g, '1');
  let value = 0n;
  for (const ch of body) {
    const n = ALPHABET.indexOf(ch);
    if (n < 0) return null;
    value = (value << 5n) | BigInt(n);
  }
  const bytes = [4, 3, 2, 1, 0].map((i) => Number((value >> BigInt(i * 8)) & 0xffn));
  const last = bytes.pop();
  const offset = last >> 4;
  if ((last & 0x0f) !== checksum([...bytes, offset])) return null;
  return { host: bytes.join('.'), port: DEFAULT_PORT + offset, code: format(body) };
}

// Accepts a room code, "host:port" or a bare host.
function resolveJoinTarget(input) {
  const raw = String(input || '').trim().replace(/^wss?:\/\//i, '').replace(/\/$/, '');
  if (!raw) throw new Error('Entre un code salon ou une adresse IP.');
  const decoded = decodeRoomCode(raw);
  if (decoded) return { address: `${decoded.host}:${decoded.port}`, code: decoded.code };
  if (/^pain/i.test(raw) && !raw.includes('.') && !raw.includes(':')) {
    throw new Error('Code salon invalide. Vérifie les caractères.');
  }
  const match = raw.match(/^([a-z0-9.-]+)(?::(\d{1,5}))?$/i);
  if (match && (match[2] || raw.includes('.') || raw.toLowerCase() === 'localhost')) {
    const port = match[2] ? Number(match[2]) : DEFAULT_PORT;
    if (port < 1 || port > 65535) throw new Error('Port invalide.');
    return { address: `${match[1]}:${port}`, code: null };
  }
  throw new Error('Code salon invalide. Utilise un code PAIN-XXXX-XXXX ou IP:port.');
}

module.exports = { encodeRoomCode, decodeRoomCode, resolveJoinTarget, PORT_RANGE };
