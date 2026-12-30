// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

interface IAsiController {
    struct Price {
        uint256 base;
        uint256 premium;
    }

    function rentPrice(string calldata label, uint256 duration) external view returns (Price memory);
    function rentPriceInToken(string calldata label, uint256 duration, address token)
        external
        view
        returns (uint256 base, uint256 premium);
}

interface IAsiRegistrar {
    struct RegisterArgs {
        string label;
        address wrappedOwner; // the buyer: receives the name directly
        uint256 duration;
        bytes32 userSecret;
        address resolver;
        bytes[] data; // record writes, applied in the same transaction
        uint16 ownerControlledFuses;
        bytes32 referrer; // unused here: leave it zero
    }

    function register(RegisterArgs calldata a) external payable returns (uint256 expires);
    function registerWithToken(RegisterArgs calldata a, address token) external returns (uint256 expires);
    function renew(string calldata label, uint256 duration) external payable returns (uint256 expires);
    function renewWithToken(string calldata label, uint256 duration, address token)
        external
        returns (uint256 expires);
}

/// @title AsiRouter
/// @notice EXAMPLE, NOT AUDITED, NOT FOR PRODUCTION: it registers through the wrapped registrar, which is
///         no longer recommended for new registrations (see the README). Sells .asi registrations and renewals with your markup on top.
///         You deploy it, own it and set the price. It is an ordinary caller of the public .asi
///         registrar, so it needs no role, allowlist or approval.
///
///         1. commitment = registrar.makeCommitment(args); controller.commit(commitment)
///         2. at least 60 seconds later: router.register{value}(args) or registerWithToken(...)
///
///         The name goes straight to args.wrappedOwner; the router never holds it.
contract AsiRouter is Ownable2Step, ReentrancyGuard {
    using SafeERC20 for IERC20;

    IAsiController public constant CONTROLLER = IAsiController(0xeFd488CaD139eAb30d63C7e16A286f6Afe2F26EB);
    IAsiRegistrar public constant REGISTRAR = IAsiRegistrar(0xc8280A388469E1f619cef154bDba6E67465f30d8);

    uint256 public constant MAX_MARKUP_BPS = 10_000; // 100% of the yearly price

    /// @notice Your margin, in basis points of the yearly price. Never charged on the temporary
    ///         premium of a recently expired name.
    uint256 public markupBps;

    event MarkupSet(uint256 bps);
    /// @param token address(0) for ETH
    event Sold(string label, address indexed buyer, address indexed token, uint256 cost, uint256 markup, bool renewal);

    error MarkupTooHigh();
    error CostAboveMax(uint256 total, uint256 max);
    error TransferFailed();

    constructor(address owner_, uint256 markupBps_) Ownable(owner_) {
        _setMarkup(markupBps_);
    }

    // ---------------------------------------------------------------- price

    /// @param token address(0) for ETH, or a stablecoin the controller accepts (USDC, USDT)
    /// @return cost what the .asi registrar charges
    /// @return markup what this router keeps
    function quote(string calldata label, uint256 duration, address token, bool renewal)
        public
        view
        returns (uint256 cost, uint256 markup)
    {
        uint256 base;
        uint256 premium;
        if (token == address(0)) {
            IAsiController.Price memory p = CONTROLLER.rentPrice(label, duration);
            (base, premium) = (p.base, p.premium);
        } else {
            (base, premium) = CONTROLLER.rentPriceInToken(label, duration, token);
        }
        cost = renewal ? base : base + premium;
        markup = (base * markupBps) / 10_000;
    }

    // ---------------------------------------------------------------- sell

    /// @notice Pay in ETH. msg.value is the most you pay; the rest comes back.
    function register(IAsiRegistrar.RegisterArgs calldata a) external payable nonReentrant returns (uint256 expires) {
        (uint256 cost, uint256 markup) = _checked(a.label, a.duration, address(0), false, msg.value);
        expires = REGISTRAR.register{value: cost}(a);
        emit Sold(a.label, a.wrappedOwner, address(0), cost, markup, false);
        _sendETH(msg.sender, msg.value - cost - markup);
    }

    /// @notice Pay in a stablecoin, after approving this router for at least the total.
    function registerWithToken(IAsiRegistrar.RegisterArgs calldata a, address token, uint256 maxTotal)
        external
        nonReentrant
        returns (uint256 expires)
    {
        (uint256 cost, uint256 markup) = _checked(a.label, a.duration, token, false, maxTotal);
        _pull(token, cost, markup);
        expires = REGISTRAR.registerWithToken(a, token);
        emit Sold(a.label, a.wrappedOwner, token, cost, markup, false);
    }

    /// @notice Anyone can renew any name. Pay in ETH; the excess comes back.
    function renew(string calldata label, uint256 duration) external payable nonReentrant returns (uint256 expires) {
        (uint256 cost, uint256 markup) = _checked(label, duration, address(0), true, msg.value);
        expires = REGISTRAR.renew{value: cost}(label, duration);
        emit Sold(label, msg.sender, address(0), cost, markup, true);
        _sendETH(msg.sender, msg.value - cost - markup);
    }

    function renewWithToken(string calldata label, uint256 duration, address token, uint256 maxTotal)
        external
        nonReentrant
        returns (uint256 expires)
    {
        (uint256 cost, uint256 markup) = _checked(label, duration, token, true, maxTotal);
        _pull(token, cost, markup);
        expires = REGISTRAR.renewWithToken(label, duration, token);
        emit Sold(label, msg.sender, token, cost, markup, true);
    }

    // ---------------------------------------------------------------- owner

    function setMarkup(uint256 bps) external onlyOwner {
        _setMarkup(bps);
    }

    /// @notice Send everything earned to `to`. The router holds only markup between transactions.
    function withdraw(address token, address to) external onlyOwner nonReentrant {
        if (token == address(0)) _sendETH(to, address(this).balance);
        else IERC20(token).safeTransfer(to, IERC20(token).balanceOf(address(this)));
    }

    // ---------------------------------------------------------------- internal

    function _checked(string calldata label, uint256 duration, address token, bool renewal, uint256 max)
        private
        view
        returns (uint256 cost, uint256 markup)
    {
        (cost, markup) = quote(label, duration, token, renewal);
        if (cost + markup > max) revert CostAboveMax(cost + markup, max);
    }

    function _pull(address token, uint256 cost, uint256 markup) private {
        IERC20(token).safeTransferFrom(msg.sender, address(this), cost + markup);
        IERC20(token).forceApprove(address(REGISTRAR), cost);
    }

    function _setMarkup(uint256 bps) private {
        if (bps > MAX_MARKUP_BPS) revert MarkupTooHigh();
        markupBps = bps;
        emit MarkupSet(bps);
    }

    function _sendETH(address to, uint256 amount) private {
        if (amount == 0) return;
        (bool ok,) = to.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}
