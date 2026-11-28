// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/security/ReentrancyGuard.sol";
import {ERC165} from "@openzeppelin/contracts/utils/introspection/ERC165.sol";
import {IERC165} from "@openzeppelin/contracts/utils/introspection/IERC165.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

import {BaseRegistrarImplementation} from "../ens/ethregistrar/BaseRegistrarImplementation.sol";
import {StringUtils} from "../ens/utils/StringUtils.sol";
import {Resolver} from "../ens/resolvers/Resolver.sol";
import {ENS} from "../ens/registry/ENS.sol";
import {IReverseRegistrar} from "../ens/reverseRegistrar/IReverseRegistrar.sol";
import {IDefaultReverseRegistrar} from "../ens/reverseRegistrar/IDefaultReverseRegistrar.sol";
import {IETHRegistrarController, IPriceOracle} from "../ens/ethregistrar/IETHRegistrarController.sol";
import {ASIPriceOracle} from "./ASIPriceOracle.sol";

/// @title ASIRegistrarController
/// @notice Commit/reveal registrar for .asi, forked from ENS ETHRegistrarController v1.7.0
///         (MIT, True Names Ltd). Changes:
///         - TLD is .asi; names of 1+ characters are valid (1-3 chars are priced as premium).
///         - Registration and renewal can be paid in ETH or in an allowlisted USD stablecoin.
///         - ETH refunds use call (works for smart-contract wallets), and entry points are nonReentrant.
///         The ABI for ETH payments is identical to ENS's, so ENS tooling works unchanged.
contract ASIRegistrarController is Ownable, ReentrancyGuard, IETHRegistrarController, ERC165 {
    using StringUtils for *;
    using SafeERC20 for IERC20;

    uint8 constant REVERSE_RECORD_ETHEREUM_BIT = 1;
    uint8 constant REVERSE_RECORD_DEFAULT_BIT = 2;

    uint256 public constant MIN_REGISTRATION_DURATION = 28 days;

    /// @notice namehash("asi")
    bytes32 public constant ASI_NODE = 0xbc2f332e8aea2d6fa479b875008d7cae2a833e44b2bd61f1335c3f923ce88a1e;

    ENS public immutable ens;
    BaseRegistrarImplementation public immutable base;
    uint256 public immutable minCommitmentAge;
    uint256 public immutable maxCommitmentAge;
    IReverseRegistrar public immutable reverseRegistrar;
    IDefaultReverseRegistrar public immutable defaultReverseRegistrar;
    ASIPriceOracle public immutable prices;

    mapping(bytes32 => uint256) public commitments;

    /// @notice Accepted stablecoins => their decimals (0 = not accepted).
    mapping(address => uint8) public tokenDecimals;

    error CommitmentNotFound(bytes32 commitment);
    error CommitmentTooNew(bytes32 commitment, uint256 minimumCommitmentTimestamp, uint256 currentTimestamp);
    error CommitmentTooOld(bytes32 commitment, uint256 maximumCommitmentTimestamp, uint256 currentTimestamp);
    error NameNotAvailable(string name);
    error DurationTooShort(uint256 duration);
    error ResolverRequiredWhenDataSupplied();
    error ResolverRequiredForReverseRecord();
    error UnexpiredCommitmentExists(bytes32 commitment);
    error InsufficientValue();
    error MaxCommitmentAgeTooLow();
    error MaxCommitmentAgeTooHigh();
    error TokenNotAccepted(address token);
    error TransferFailed();

    event NameRegistered(
        string label,
        bytes32 indexed labelhash,
        address indexed owner,
        uint256 baseCost,
        uint256 premium,
        uint256 expires,
        bytes32 referrer
    );
    event NameRenewed(string label, bytes32 indexed labelhash, uint256 cost, uint256 expires, bytes32 referrer);
    /// @notice Emitted alongside NameRegistered/NameRenewed when paid in a stablecoin.
    ///         Costs in NameRegistered/NameRenewed are then in token units.
    event PaidWithToken(bytes32 indexed labelhash, address indexed token, uint256 amount);
    event TokenAccepted(address indexed token, uint8 decimals);
    event TokenRemoved(address indexed token);

    constructor(
        BaseRegistrarImplementation _base,
        ASIPriceOracle _prices,
        uint256 _minCommitmentAge,
        uint256 _maxCommitmentAge,
        IReverseRegistrar _reverseRegistrar,
        IDefaultReverseRegistrar _defaultReverseRegistrar,
        ENS _ens
    ) {
        if (_maxCommitmentAge <= _minCommitmentAge) revert MaxCommitmentAgeTooLow();
        if (_maxCommitmentAge > block.timestamp) revert MaxCommitmentAgeTooHigh();
        ens = _ens;
        base = _base;
        prices = _prices;
        minCommitmentAge = _minCommitmentAge;
        maxCommitmentAge = _maxCommitmentAge;
        reverseRegistrar = _reverseRegistrar;
        defaultReverseRegistrar = _defaultReverseRegistrar;
    }

    // ---------------------------------------------------------------- admin

    function setToken(address token, bool accepted) external onlyOwner {
        if (accepted) {
            uint8 dec = IERC20Metadata(token).decimals();
            require(dec > 0 && dec <= 18, "bad decimals");
            tokenDecimals[token] = dec;
            emit TokenAccepted(token, dec);
        } else {
            delete tokenDecimals[token];
            emit TokenRemoved(token);
        }
    }

    /// @notice Sends all ETH to the owner (the Safe).
    function withdraw() external {
        (bool ok,) = payable(owner()).call{value: address(this).balance}("");
        if (!ok) revert TransferFailed();
    }

    /// @notice Sends all of `token` to the owner (the Safe).
    function withdrawToken(IERC20 token) external {
        token.safeTransfer(owner(), token.balanceOf(address(this)));
    }

    // ---------------------------------------------------------------- views

    function rentPrice(string calldata label, uint256 duration)
        public
        view
        override
        returns (IPriceOracle.Price memory price)
    {
        price = prices.price(label, base.nameExpires(uint256(keccak256(bytes(label)))), duration);
    }

    /// @notice Price in `token` units for registering/renewing `label` for `duration`.
    function rentPriceInToken(string calldata label, uint256 duration, address token)
        public
        view
        returns (uint256 baseAmount, uint256 premiumAmount)
    {
        uint8 dec = tokenDecimals[token];
        if (dec == 0) revert TokenNotAccepted(token);
        IPriceOracle.Price memory usd =
            prices.priceUSD(label, base.nameExpires(uint256(keccak256(bytes(label)))), duration);
        baseAmount = _toToken(usd.base, dec);
        premiumAmount = _toToken(usd.premium, dec);
    }

    function valid(string calldata label) public pure returns (bool) {
        return label.strlen() >= 1;
    }

    function available(string calldata label) public view override returns (bool) {
        return valid(label) && base.available(uint256(keccak256(bytes(label))));
    }

    function makeCommitment(Registration calldata registration) public pure override returns (bytes32) {
        if (registration.data.length > 0 && registration.resolver == address(0)) {
            revert ResolverRequiredWhenDataSupplied();
        }
        if (registration.reverseRecord != 0 && registration.resolver == address(0)) {
            revert ResolverRequiredForReverseRecord();
        }
        if (registration.duration < MIN_REGISTRATION_DURATION) revert DurationTooShort(registration.duration);
        return keccak256(abi.encode(registration));
    }

    // ---------------------------------------------------------------- writes

    function commit(bytes32 commitment) public override {
        if (commitments[commitment] + maxCommitmentAge >= block.timestamp) {
            revert UnexpiredCommitmentExists(commitment);
        }
        commitments[commitment] = block.timestamp;
    }

    /// @notice Register paying ETH. Same ABI as ENS.
    function register(Registration calldata registration) public payable override nonReentrant {
        IPriceOracle.Price memory price = rentPrice(registration.label, registration.duration);
        uint256 total = price.base + price.premium;
        if (msg.value < total) revert InsufficientValue();

        _register(registration, price.base, price.premium);

        if (msg.value > total) _sendETH(msg.sender, msg.value - total);
    }

    /// @notice Register paying an accepted stablecoin. Caller must approve the amount first.
    function registerWithToken(Registration calldata registration, address token) external nonReentrant {
        (uint256 baseAmount, uint256 premiumAmount) =
            rentPriceInToken(registration.label, registration.duration, token);
        uint256 total = baseAmount + premiumAmount;
        IERC20(token).safeTransferFrom(msg.sender, address(this), total);

        bytes32 labelhash = _register(registration, baseAmount, premiumAmount);
        emit PaidWithToken(labelhash, token, total);
    }

    /// @notice Renew paying ETH. Same ABI as ENS.
    function renew(string calldata label, uint256 duration, bytes32 referrer)
        external
        payable
        override
        nonReentrant
    {
        IPriceOracle.Price memory price = rentPrice(label, duration);
        if (msg.value < price.base) revert InsufficientValue();

        bytes32 labelhash = keccak256(bytes(label));
        uint256 expires = base.renew(uint256(labelhash), duration);
        emit NameRenewed(label, labelhash, price.base, expires, referrer);

        if (msg.value > price.base) _sendETH(msg.sender, msg.value - price.base);
    }

    /// @notice Renew paying an accepted stablecoin. No premium applies to renewals.
    function renewWithToken(string calldata label, uint256 duration, bytes32 referrer, address token)
        external
        nonReentrant
    {
        (uint256 baseAmount,) = rentPriceInToken(label, duration, token);
        IERC20(token).safeTransferFrom(msg.sender, address(this), baseAmount);

        bytes32 labelhash = keccak256(bytes(label));
        uint256 expires = base.renew(uint256(labelhash), duration);
        emit NameRenewed(label, labelhash, baseAmount, expires, referrer);
        emit PaidWithToken(labelhash, token, baseAmount);
    }

    function supportsInterface(bytes4 interfaceID) public view override returns (bool) {
        return interfaceID == type(IETHRegistrarController).interfaceId || super.supportsInterface(interfaceID);
    }

    // ---------------------------------------------------------------- internal

    function _register(Registration calldata registration, uint256 baseCost, uint256 premium)
        internal
        returns (bytes32 labelhash)
    {
        labelhash = keccak256(bytes(registration.label));
        if (!valid(registration.label) || !base.available(uint256(labelhash))) {
            revert NameNotAvailable(registration.label);
        }

        bytes32 commitment = makeCommitment(registration);
        uint256 ts = commitments[commitment];
        if (ts + minCommitmentAge > block.timestamp) {
            revert CommitmentTooNew(commitment, ts + minCommitmentAge, block.timestamp);
        }
        if (ts + maxCommitmentAge <= block.timestamp) {
            if (ts == 0) revert CommitmentNotFound(commitment);
            revert CommitmentTooOld(commitment, ts + maxCommitmentAge, block.timestamp);
        }
        delete commitments[commitment];

        uint256 expires;
        if (registration.resolver == address(0)) {
            expires = base.register(uint256(labelhash), registration.owner, registration.duration);
        } else {
            expires = base.register(uint256(labelhash), address(this), registration.duration);

            bytes32 namehash = keccak256(abi.encodePacked(ASI_NODE, labelhash));
            ens.setRecord(namehash, registration.owner, registration.resolver, 0);
            if (registration.data.length > 0) {
                Resolver(registration.resolver).multicallWithNodeCheck(namehash, registration.data);
            }
            base.transferFrom(address(this), registration.owner, uint256(labelhash));

            string memory fullName = string.concat(registration.label, ".asi");
            if (registration.reverseRecord & REVERSE_RECORD_ETHEREUM_BIT != 0) {
                reverseRegistrar.setNameForAddr(msg.sender, msg.sender, registration.resolver, fullName);
            }
            if (registration.reverseRecord & REVERSE_RECORD_DEFAULT_BIT != 0) {
                defaultReverseRegistrar.setNameForAddr(msg.sender, fullName);
            }
        }

        emit NameRegistered(
            registration.label, labelhash, registration.owner, baseCost, premium, expires, registration.referrer
        );
    }

    /// @dev attoUSD (18 dec) -> token units, rounded up.
    function _toToken(uint256 attoUSD, uint8 dec) internal pure returns (uint256) {
        if (attoUSD == 0) return 0;
        uint256 scale = 10 ** (18 - dec);
        return (attoUSD + scale - 1) / scale;
    }

    function _sendETH(address to, uint256 amount) internal {
        (bool ok,) = payable(to).call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}
