// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import { Counter } from "../src/Counter.sol";

contract CounterTest {
    Counter internal counter;

    function setUp() public {
        counter = new Counter();
    }

    function test_Increment() public {
        counter.increment();
        require(counter.number() == 1, "counter should increment to 1");
    }

    function test_SetNumber() public {
        counter.setNumber(42);
        require(counter.number() == 42, "counter should be set to 42");
    }

    function testFuzz_SetNumber(uint96 newNumber) public {
        counter.setNumber(newNumber);
        require(counter.number() == newNumber, "fuzz setNumber mismatch");
    }

    function invariant_NumberIsNonNegative() public view {
        require(counter.number() >= 0, "counter must stay non-negative");
    }
}
