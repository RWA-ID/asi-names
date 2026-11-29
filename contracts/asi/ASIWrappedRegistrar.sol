// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/security/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IERC1155Receiver} from "@openzeppelin/contracts/token/ERC1155/IERC1155Receiver.sol";
import {IERC721Receiver} from "@openzeppelin/contracts/token/ERC721/IERC721Receiver.sol";

import {BaseRegistrarImplementation} from "../ens/ethregistrar/BaseRegistrarImplementation.sol";
import {IETHRegistrarController, IPriceOracle} from "../ens/ethregistrar/IETHRegistrarController.sol";
import {INameWrapper} from "../ens/wrapper/INameWrapper.sol";
import {ASIRegistrarController} from "./ASIRegistrarController.sol";

/// @title ASIWrappedRegistrar
/// @notice Registers .asi names already wrapped in the NameWrapper (so they carry the onchain card
///         art), and renews wrapped names through the NameWrapper so its expiry stays in sync.
///
///         Register (2 txs, same commit/reveal as the controller):
///           1. c = makeCommitment(args); controller.commit(c)
///           2. after minCommitmentAge: register{value}(args) or registerWithToken(args, token)
///         The controller sees this contract as the owner; the commitment's secret is
///         keccak256(abi.encode(wrappedOwner, userSecret)), so nobody can reuse a pending
///         commitment to wrap the name to a different owner.
///
///         Renew: renew{value}(label, duration) / renewWithToken(...) call NameWrapper.renew, which
///         extends the registrar AND the wrapper expiry. `sync(label)` re-syncs for free a wrapped
///         name that was renewed directly on the controller.
///
///         Needs: NameWrapper.setController(this, true) by the Safe (for renew/sync only).
///         Renewal fees are held here and withdrawn to the owner (the Safe); registration fees
///         go to the controller as usual.
contract ASIWrappedRegistrar is Ownable, ReentrancyGuard, IERC721Receiver {
    using SafeERC20 for IERC20;

    ASIRegistrarController public immutable controller;
    BaseRegistrarImplementation public immutable base;
    INameWrapper public immutable wrapper;

    struct RegisterArgs {
        string label;
        address wrappedOwner;
        uint256 duration;
        bytes32 userSecret;
        address resolver; // required (records + wrapper resolver)
        bytes[] data; // resolver calls (setAddr, setText, setContenthash...) with the name's node
        uint16 ownerControlledFuses; // 0 = none burned
        bytes32 referrer;
    }

    event WrappedRegistered(string label, bytes32 indexed labelhash, address indexed owner, uint256 expires);
    event WrappedRenewed(string label, bytes32 indexed labelhash, uint256 cost, address token, uint256 expires);

    error ResolverRequired();
    error InsufficientValue();
    error TransferFailed();

    constructor(ASIRegistrarController _controller, INameWrapper _wrapper, address _owner) {
        controller = _controller;
        base = _controller.base();
        wrapper = _wrapper;
        base.setApprovalForAll(address(_wrapper), true);
        _transferOwnership(_owner);
    }

    // ---------------------------------------------------------------- register

    function registration(RegisterArgs calldata a) public view returns (IETHRegistrarController.Registration memory r) {
        if (a.resolver == address(0)) revert ResolverRequired();
        r = IETHRegistrarController.Registration({
            label: a.label,
            owner: address(this),
            duration: a.duration,
            secret: keccak256(abi.encode(a.wrappedOwner, a.userSecret)),
            resolver: a.resolver,
            data: a.data,
            reverseRecord: 0,
            referrer: a.referrer
        });
    }

    /// @notice The commitment to pass to controller.commit() for step 1.
    function makeCommitment(RegisterArgs calldata a) external view returns (bytes32) {
        return controller.makeCommitment(registration(a));
    }

    /// @notice Register + wrap paying ETH. Excess ETH is refunded.
    function register(RegisterArgs calldata a) external payable nonReentrant returns (uint256 expires) {
        IPriceOracle.Price memory p = controller.rentPrice(a.label, a.duration);
        uint256 total = p.base + p.premium;
        if (msg.value < total) revert InsufficientValue();
        controller.register{value: total}(registration(a));
        expires = _wrap(a);
        if (msg.value > total) _sendETH(msg.sender, msg.value - total);
    }

    /// @notice Register + wrap paying an accepted stablecoin (approve this contract first).
    function registerWithToken(RegisterArgs calldata a, address token) external nonReentrant returns (uint256 expires) {
        (uint256 b, uint256 prem) = controller.rentPriceInToken(a.label, a.duration, token);
        uint256 total = b + prem;
        IERC20(token).safeTransferFrom(msg.sender, address(this), total);
        IERC20(token).forceApprove(address(controller), total);
        controller.registerWithToken(registration(a), token);
        expires = _wrap(a);
    }

    function _wrap(RegisterArgs calldata a) internal returns (uint256 expires) {
        wrapper.wrapETH2LD(a.label, a.wrappedOwner, a.ownerControlledFuses, a.resolver);
        bytes32 labelhash = keccak256(bytes(a.label));
        expires = base.nameExpires(uint256(labelhash));
        emit WrappedRegistered(a.label, labelhash, a.wrappedOwner, expires);
    }

    // ---------------------------------------------------------------- renew

    /// @notice Renew (wrapped or not) paying ETH; keeps the NameWrapper expiry in sync.
    function renew(string calldata label, uint256 duration) external payable nonReentrant returns (uint256 expires) {
        uint256 cost = controller.rentPrice(label, duration).base;
        if (msg.value < cost) revert InsufficientValue();
        expires = _renew(label, duration, cost, address(0));
        if (msg.value > cost) _sendETH(msg.sender, msg.value - cost);
    }

    /// @notice Renew paying an accepted stablecoin (approve this contract first).
    function renewWithToken(string calldata label, uint256 duration, address token)
        external
        nonReentrant
        returns (uint256 expires)
    {
        (uint256 cost,) = controller.rentPriceInToken(label, duration, token);
        IERC20(token).safeTransferFrom(msg.sender, address(this), cost);
        expires = _renew(label, duration, cost, token);
    }

    /// @notice Free: copy the registrar expiry into the NameWrapper (after a renewal made directly
    ///         on the controller, which only extends the registrar).
    function sync(string calldata label) external returns (uint256 expires) {
        expires = wrapper.renew(uint256(keccak256(bytes(label))), 0);
    }

    function _renew(string calldata label, uint256 duration, uint256 cost, address token)
        internal
        returns (uint256 expires)
    {
        bytes32 labelhash = keccak256(bytes(label));
        expires = wrapper.renew(uint256(labelhash), duration);
        emit WrappedRenewed(label, labelhash, cost, token, expires);
    }

    // ---------------------------------------------------------------- funds

    function withdraw() external {
        _sendETH(owner(), address(this).balance);
    }

    function withdrawToken(IERC20 token) external {
        token.safeTransfer(owner(), token.balanceOf(address(this)));
    }

    function _sendETH(address to, uint256 amount) internal {
        (bool ok,) = payable(to).call{value: amount}("");
        if (!ok) revert TransferFailed();
    }

    /// @dev The controller transfers the ERC-721 here with transferFrom; accept safe transfers too.
    function onERC721Received(address, address, uint256, bytes calldata) external pure returns (bytes4) {
        return IERC721Receiver.onERC721Received.selector;
    }
}
