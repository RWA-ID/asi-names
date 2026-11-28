// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {DNSSEC} from "../ens/dnssec-oracle/DNSSEC.sol";
import {BaseRegistrarImplementation} from "../ens/ethregistrar/BaseRegistrarImplementation.sol";
import {ASIClaimChecker} from "./ASIClaimChecker.sol";

/// @title ASIDNSClaim
/// @notice Trademark sunrise for .asi, run fully onchain.
///
///         1. The owner (the Safe) reserves trademark labels, each tied to one DNS domain,
///            e.g. "acme" -> acme.com. Reserved names are registered to this contract until
///            `sunriseEnd`, so nobody else can register them.
///         2. The holder of acme.com publishes `_asi.acme.com TXT "a=0x<owner>"` on a
///            DNSSEC-signed zone and calls `proveAndClaim` with the DNSSEC proof. The ENS
///            DNSSEC oracle verifies it onchain, and acme.asi goes to <owner>, renewed by
///            `claimDuration`.
///         3. Domains without DNSSEC go through `assign`, which the Safe approves by hand.
///         4. Reserved names nobody claims expire at `sunriseEnd`. After the 90-day grace
///            period they reach the public through the normal expiry premium.
///
///         This contract must be a controller on the BaseRegistrar.
contract ASIDNSClaim is Ownable {
    /// @notice DNSSEC verifier. Settable by the Safe so a root KSK rollover cannot strand claims
    ///         (the Safe can already `assign` any reserved name, so this adds no new trust).
    DNSSEC public oracle;
    BaseRegistrarImplementation public immutable base;
    uint256 public immutable sunriseEnd;
    /// @notice Free registration time added on a successful claim.
    uint256 public immutable claimDuration;

    /// @notice labelhash => keccak256(DNS wire-format domain) allowed to claim it.
    mapping(bytes32 => bytes32) public claimDomain;
    /// @notice labelhash => inception of the last accepted proof (prevents replays).
    mapping(bytes32 => uint32) public lastInception;

    event Reserved(string label, bytes32 indexed labelhash, bytes dnsName);
    event Unreserved(bytes32 indexed labelhash);
    event Claimed(string label, bytes32 indexed labelhash, bytes dnsName, address indexed owner, uint256 expires);
    event Assigned(string label, bytes32 indexed labelhash, address indexed owner, uint256 expires);
    event OracleChanged(address oracle);

    error SunriseOver();
    error NotReserved(string label);
    error WrongDomain(string label);
    error StaleProof(uint32 inception, uint32 lastInception);
    error NoOwnerRecord();
    error LengthMismatch();

    constructor(DNSSEC _oracle, BaseRegistrarImplementation _base, uint256 _sunriseEnd, uint256 _claimDuration) {
        require(_sunriseEnd > block.timestamp, "sunrise in past");
        oracle = _oracle;
        base = _base;
        sunriseEnd = _sunriseEnd;
        claimDuration = _claimDuration;
    }

    // ---------------------------------------------------------------- admin

    function setOracle(DNSSEC _oracle) external onlyOwner {
        oracle = _oracle;
        emit OracleChanged(address(_oracle));
    }

    /// @notice Reserve trademark labels. `dnsNames[i]` is DNS wire format, e.g. "\x04acme\x03com\x00".
    function reserve(string[] calldata labels, bytes[] calldata dnsNames) external onlyOwner {
        if (block.timestamp >= sunriseEnd) revert SunriseOver();
        if (labels.length != dnsNames.length) revert LengthMismatch();
        for (uint256 i; i < labels.length; ++i) {
            bytes32 labelhash = keccak256(bytes(labels[i]));
            uint256 id = uint256(labelhash);
            // Hold the name here until sunrise ends. Reverts if someone already owns it.
            if (base.available(id)) {
                base.register(id, address(this), sunriseEnd - block.timestamp);
            } else {
                require(base.ownerOf(id) == address(this), "not held");
            }
            claimDomain[labelhash] = keccak256(dnsNames[i]);
            emit Reserved(labels[i], labelhash, dnsNames[i]);
        }
    }

    /// @notice Detach a label from its DNS domain. The name stays held here until it expires,
    ///         unless the Safe `assign`s it.
    function unreserve(bytes32 labelhash) external onlyOwner {
        delete claimDomain[labelhash];
        emit Unreserved(labelhash);
    }

    /// @notice Manual claim, approved by the Safe (trademark holders without DNSSEC, disputes).
    function assign(string calldata label, address to) external onlyOwner {
        bytes32 labelhash = keccak256(bytes(label));
        uint256 expires = _deliver(labelhash, to);
        emit Assigned(label, labelhash, to, expires);
    }

    // ---------------------------------------------------------------- claim

    /// @notice Claim a reserved label by proving `_asi.<domain> TXT "a=0x<owner>"` with DNSSEC.
    /// @param label    The .asi label, e.g. "acme".
    /// @param dnsName  The reserved domain in DNS wire format, e.g. "\x04acme\x03com\x00".
    /// @param input    DNSSEC proof chain from the root to the TXT RRset (ENS DNSProver format).
    function proveAndClaim(string calldata label, bytes calldata dnsName, DNSSEC.RRSetWithSignature[] calldata input)
        external
        returns (address owner)
    {
        if (block.timestamp >= sunriseEnd) revert SunriseOver();
        bytes32 labelhash = keccak256(bytes(label));
        bytes32 expected = claimDomain[labelhash];
        if (expected == bytes32(0)) revert NotReserved(label);
        if (keccak256(dnsName) != expected) revert WrongDomain(label);

        (bytes memory data, uint32 inception) = oracle.verifyRRSet(input);
        if (inception <= lastInception[labelhash]) revert StaleProof(inception, lastInception[labelhash]);
        lastInception[labelhash] = inception;

        bool found;
        (owner, found) = ASIClaimChecker.getOwnerAddress(dnsName, data);
        if (!found || owner == address(0)) revert NoOwnerRecord();

        uint256 expires = _deliver(labelhash, owner);
        emit Claimed(label, labelhash, dnsName, owner, expires);
    }

    // ---------------------------------------------------------------- internal

    function _deliver(bytes32 labelhash, address to) internal returns (uint256 expires) {
        uint256 id = uint256(labelhash);
        delete claimDomain[labelhash];
        expires = base.renew(id, claimDuration);
        base.reclaim(id, to); // registry owner = claimant
        base.transferFrom(address(this), to, id); // ERC-721 = claimant
    }
}
