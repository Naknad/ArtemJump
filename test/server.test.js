'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { isLocalAddress, isLoopback } = require('../server.js');

test('пускает loopback и приватные IPv4', () => {
  const allowed = [
    '127.0.0.1',
    '127.5.5.5',
    '10.0.0.1',
    '10.255.255.255',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.0.1',
    '192.168.1.100',
    '169.254.10.20',
    '::1',
    '::ffff:127.0.0.1',
    '::ffff:192.168.1.50',
    '::ffff:10.1.2.3',
    'fe80::1',
    'febf::abcd',
    'fc00::1',
    'fd12:3456::1',
  ];
  for (const addr of allowed) {
    assert.strictEqual(isLocalAddress(addr), true, addr);
  }
});

test('блокирует публичные и некорректные адреса', () => {
  const denied = [
    '8.8.8.8',
    '1.1.1.1',
    '11.0.0.1',
    '172.15.0.1',
    '172.32.0.1',
    '192.169.1.1',
    '192.168.1.256',
    '2001:4860:4860::8888',
    '::ffff:8.8.8.8',
    'fec0::1',
    '',
    undefined,
    null,
  ];
  for (const addr of denied) {
    assert.strictEqual(isLocalAddress(addr), false, String(addr));
  }
});

test('isLoopback пускает только сам компьютер сервера', () => {
  const allowed = ['127.0.0.1', '127.5.5.5', '::1', '::ffff:127.0.0.1'];
  for (const addr of allowed) {
    assert.strictEqual(isLoopback(addr), true, addr);
  }
  const denied = [
    '10.0.0.1',
    '192.168.1.50',
    '172.16.0.1',
    '169.254.1.1',
    '::ffff:192.168.1.50',
    'fe80::1',
    'fc00::1',
    '8.8.8.8',
    '',
    undefined,
    null,
  ];
  for (const addr of denied) {
    assert.strictEqual(isLoopback(addr), false, String(addr));
  }
});