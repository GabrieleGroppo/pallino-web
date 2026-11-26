import { describe, expect, it } from 'vitest';
import { MAX_QR_BYTES, qrCode, type QrCode } from './qrCode';

// the cases of QrCodeTest.kt; the fixture is what another encoder (python-qrcode 8.2, byte mode, level M, mask 2) makes of
// the same link, module for module
const LINK = 'https://cloud.pallino.me/invite#Q2xhdWRlIG1hZGUgdGhpcyBmaXh0dXJlIG9uIHB1cnB';
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const rows = (qr: QrCode) => range(qr.size).map((y) => range(qr.size).map((x) => (qr.dark(x, y) ? '1' : '0')).join(''));

describe('the QR code of an invitation', () => {
	it('is the code another encoder makes', () => {
		const qr = qrCode(LINK, 2);
		expect(qr.version).toBe(5);
		expect(rows(qr)).toEqual(FIXTURE);
	});

	it('is the smallest that holds the text', () => {
		expect(qrCode('a'.repeat(14)).version).toBe(1);
		expect(qrCode('a'.repeat(15)).version).toBe(2);
		expect(qrCode('a'.repeat(MAX_QR_BYTES)).version).toBe(40);
		expect(() => qrCode('a'.repeat(MAX_QR_BYTES + 1))).toThrow(RangeError);
		// bytes, not characters: "€" is three
		expect(qrCode('€'.repeat(5)).version).toBe(qrCode('aaa'.repeat(5)).version);
	});

	it('has its three finders in their corners', () => {
		const qr = qrCode(LINK);
		for (const [cx, cy] of [
			[3, 3],
			[qr.size - 4, 3],
			[3, qr.size - 4]
		]) {
			for (let d = -3; d <= 3; d++) expect(qr.dark(cx + d, cy - 3) && qr.dark(cx + d, cy + 3) && qr.dark(cx - 3, cy + d) && qr.dark(cx + 3, cy + d)).toBe(true);
			expect(qr.dark(cx, cy) && !qr.dark(cx - 2, cy) && !qr.dark(cx + 2, cy)).toBe(true);
		}
	});

	it('carries the format of the mask chosen', () => {
		const qr = qrCode(LINK);
		const format = [...range(6).map((i) => qr.dark(8, i)), qr.dark(8, 7), qr.dark(8, 8), qr.dark(7, 8), ...range(6).map((i) => qr.dark(5 - i, 8))];
		const bits = format.reduce((sum, on, i) => sum + (on ? 1 << i : 0), 0) ^ 0x5412;
		// level M is 00, then the mask
		expect(bits >>> 13).toBe(0);
		expect(rows(qrCode(LINK, (bits >>> 10) & 7))).toEqual(rows(qr));
	});
});

const FIXTURE = [
	'1111111001001100101010110000101111111',
	'1000001000010000011100100001001000001',
	'1011101010001110001111101011001011101',
	'1011101011101110110110111110001011101',
	'1011101010111111000101011100101011101',
	'1000001011101011101011100001001000001',
	'1111111010101010101010101010101111111',
	'0000000011001000100001100001000000000',
	'1011111001000000001001100101101111100',
	'1010100000111101110000011111110101110',
	'0000001100111110001001000011101001111',
	'0100100110011010101101110001010010001',
	'1011001000001010010010101111111011011',
	'1000110111101101111010010000100100011',
	'1100001100100101110011000001001111011',
	'1010000000011011011101100000101110001',
	'1101011110100000100001111110011010100',
	'1100010010001011011010000100100100010',
	'0111001000010011101000100011110110111',
	'0001000100111101001111001001101100001',
	'0010001010101101010100111110011010000',
	'1110000100011111101100110000000001000',
	'1100011000101101001011001011001111011',
	'0111110110101011100011010001110110011',
	'0101111110010010001001111011011000101',
	'1101010010000101100111000110110100000',
	'1010101000010100000010101001010000011',
	'1011110010000110101101000010010100010',
	'1000011100001110000000111111111111100',
	'0000000011011010110111011101100011010',
	'1111111001110011010000000000101010101',
	'1000001011110010011011010000100011010',
	'1011101011100011100000011011111110111',
	'1011101011101001001110110100011010001',
	'1011101010110001110011001110010000111',
	'1000001001001111000001111001000010001',
	'1111111011100011100010111110011011111'
];
