import test from "node:test";
import assert from "node:assert/strict";
import parser from "../../src/main/resources/static/js/sequence-parser.js";
const { parseSequence } = parser;

test("reads arm commands in order and allows full yaw rotations", () => {
    const input = "165,-75,720,15\r\n\r\n-165,75,-720,30";

    assert.deepEqual(parseSequence("arm", input), [
        { roll: 165, pitch: -75, yaw: 720, speed: 15 },
        { roll: -165, pitch: 75, yaw: -720, speed: 30 }
    ]);
});

test("reads a mobile waypoint with a decimal and a zero coordinate", () => {
    assert.deepEqual(parseSequence("mobile", "-2.5, 0, 3"), [
        { x: -2.5, y: 0, speed: 3 }
    ]);
});

test("reports the line and field that need correcting", () => {
    const input = "0,0,0,5\n166,0,0,5";
    assert.throws(() => parseSequence("arm", input), /Line 2: roll/);
    assert.throws(() => parseSequence("arm", "0,-76,0,5"), /pitch/);
});

test("rejects missing values, invalid speeds and empty sequences", () => {
    assert.throws(() => parseSequence("mobile", "1,,2"), /number for y/);
    assert.throws(() => parseSequence("mobile", "1,2,0"), /speed/);
    assert.throws(() => parseSequence("mobile", "1,2,Infinity"), /number for speed/);
    assert.throws(() => parseSequence("arm", "1,2,3"), /enter roll/);
    assert.throws(() => parseSequence("mobile", " \n "), /at least one/);
});