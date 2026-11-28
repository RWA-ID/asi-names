// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {DNSSEC} from "../contracts/ens/dnssec-oracle/DNSSEC.sol";

contract MockFeed {
    int256 public answer;
    uint256 public updatedAt;

    constructor(int256 _answer) {
        set(_answer);
    }

    function set(int256 _answer) public {
        answer = _answer;
        updatedAt = block.timestamp;
    }

    function setUpdatedAt(uint256 t) external {
        updatedAt = t;
    }

    function decimals() external pure returns (uint8) {
        return 8;
    }

    function latestRoundData() external view returns (uint80, int256, uint256, uint256, uint80) {
        return (1, answer, updatedAt, updatedAt, 1);
    }
}

contract MockUSD is ERC20 {
    constructor(string memory sym) ERC20(sym, sym) {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

/// @notice Returns whatever RRset the test preloads, as if the DNSSEC chain were valid.
contract MockDNSSEC is DNSSEC {
    bytes public rrs;
    uint32 public inception;

    function load(bytes memory _rrs, uint32 _inception) external {
        rrs = _rrs;
        inception = _inception;
    }

    function verifyRRSet(RRSetWithSignature[] memory) external view override returns (bytes memory, uint32) {
        return (rrs, inception);
    }

    function verifyRRSet(RRSetWithSignature[] memory, uint256) public view override returns (bytes memory, uint32) {
        return (rrs, inception);
    }
}
