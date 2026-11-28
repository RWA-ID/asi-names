// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {IERC165} from "@openzeppelin/contracts/utils/introspection/IERC165.sol";
import {IPriceOracle} from "../ens/ethregistrar/IPriceOracle.sol";
import {StringUtils} from "../ens/utils/StringUtils.sol";

/// @notice Minimal Chainlink AggregatorV3 interface.
interface IAggregatorV3 {
    function latestRoundData()
        external
        view
        returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound);

    function decimals() external view returns (uint8);
}

/// @title ASIPriceOracle
/// @notice USD-denominated rent for .asi names, tiered by length (1, 2, 3, 4+ chars),
///         with the ENS exponential premium on recently expired names.
///         `price()` returns wei (IPriceOracle, for ETH payments); `priceUSD()` returns
///         18-decimal USD (for stablecoin payments).
/// @dev Premium math is copied from ENS ExponentialPremiumPriceOracle (MIT, True Names Ltd).
contract ASIPriceOracle is IPriceOracle, Ownable {
    using StringUtils for *;

    uint256 public constant GRACE_PERIOD = 90 days;
    uint256 public constant PRECISION = 1e18;

    /// @notice ETH/USD Chainlink feed.
    IAggregatorV3 public immutable usdOracle;
    /// @notice Max age of a feed answer before prices revert.
    uint256 public immutable maxFeedAge;

    /// @notice Rent in attoUSD per second, index 0 = 1 char ... index 3 = 4+ chars.
    uint256[4] public rentPrices;

    /// @notice Starting premium (attoUSD) right after the grace period ends.
    uint256 public startPremium;
    /// @notice Number of days the premium decays over (halves every day).
    uint256 public premiumDays;

    event RentPricesChanged(uint256[4] prices);
    event PremiumChanged(uint256 startPremium, uint256 totalDays);

    error StaleFeed(uint256 updatedAt);
    error BadFeedAnswer(int256 answer);

    constructor(
        IAggregatorV3 _usdOracle,
        uint256 _maxFeedAge,
        uint256[4] memory _rentPrices,
        uint256 _startPremium,
        uint256 _premiumDays
    ) {
        usdOracle = _usdOracle;
        maxFeedAge = _maxFeedAge;
        rentPrices = _rentPrices;
        startPremium = _startPremium;
        premiumDays = _premiumDays;
        emit RentPricesChanged(_rentPrices);
        emit PremiumChanged(_startPremium, _premiumDays);
    }

    // ---------------------------------------------------------------- admin

    function setRentPrices(uint256[4] calldata _rentPrices) external onlyOwner {
        rentPrices = _rentPrices;
        emit RentPricesChanged(_rentPrices);
    }

    function setPremium(uint256 _startPremium, uint256 _premiumDays) external onlyOwner {
        startPremium = _startPremium;
        premiumDays = _premiumDays;
        emit PremiumChanged(_startPremium, _premiumDays);
    }

    // ---------------------------------------------------------------- pricing

    /// @inheritdoc IPriceOracle
    function price(string calldata name, uint256 expires, uint256 duration)
        external
        view
        override
        returns (IPriceOracle.Price memory)
    {
        IPriceOracle.Price memory usd = priceUSD(name, expires, duration);
        return IPriceOracle.Price({base: attoUSDToWei(usd.base), premium: attoUSDToWei(usd.premium)});
    }

    /// @notice Same as price() but in attoUSD (18 decimals).
    function priceUSD(string calldata name, uint256 expires, uint256 duration)
        public
        view
        returns (IPriceOracle.Price memory)
    {
        return IPriceOracle.Price({base: _basePrice(name, duration), premium: _premium(expires)});
    }

    function _basePrice(string calldata name, uint256 duration) internal view returns (uint256) {
        uint256 len = name.strlen();
        uint256 idx = len >= 4 ? 3 : (len == 0 ? 0 : len - 1);
        return rentPrices[idx] * duration;
    }

    function _premium(uint256 expires) internal view returns (uint256) {
        if (expires == 0) return 0; // never registered
        expires = expires + GRACE_PERIOD;
        if (expires > block.timestamp) return 0;
        uint256 endValue = startPremium >> premiumDays;
        uint256 p = decayedPremium(startPremium, block.timestamp - expires);
        return p >= endValue ? p - endValue : 0;
    }

    /// @notice Current ETH/USD price with 8 decimals.
    function ethPrice() public view returns (uint256) {
        (, int256 answer,, uint256 updatedAt,) = usdOracle.latestRoundData();
        if (answer <= 0) revert BadFeedAnswer(answer);
        if (block.timestamp - updatedAt > maxFeedAge) revert StaleFeed(updatedAt);
        return uint256(answer);
    }

    function attoUSDToWei(uint256 amount) public view returns (uint256) {
        if (amount == 0) return 0;
        uint256 p = ethPrice();
        return (amount * 1e8 + p - 1) / p; // round up so the registrar is never short-paid
    }

    function supportsInterface(bytes4 interfaceID) public view virtual returns (bool) {
        return interfaceID == type(IERC165).interfaceId || interfaceID == type(IPriceOracle).interfaceId;
    }

    // ---------------------------------------------------------------- premium math (ENS)

    uint256 constant bit1 = 999989423469314432;
    uint256 constant bit2 = 999978847050491904;
    uint256 constant bit3 = 999957694548431104;
    uint256 constant bit4 = 999915390886613504;
    uint256 constant bit5 = 999830788931929088;
    uint256 constant bit6 = 999661606496243712;
    uint256 constant bit7 = 999323327502650752;
    uint256 constant bit8 = 998647112890970240;
    uint256 constant bit9 = 997296056085470080;
    uint256 constant bit10 = 994599423483633152;
    uint256 constant bit11 = 989228013193975424;
    uint256 constant bit12 = 978572062087700096;
    uint256 constant bit13 = 957603280698573696;
    uint256 constant bit14 = 917004043204671232;
    uint256 constant bit15 = 840896415253714560;
    uint256 constant bit16 = 707106781186547584;

    function decayedPremium(uint256 _startPremium, uint256 elapsed) public pure returns (uint256) {
        uint256 daysPast = (elapsed * PRECISION) / 1 days;
        uint256 intDays = daysPast / PRECISION;
        if (intDays >= 256) return 0;
        uint256 premium = _startPremium >> intDays;
        uint256 partDay = (daysPast - intDays * PRECISION);
        uint256 fraction = (partDay * (2 ** 16)) / PRECISION;
        return _addFractionalPremium(fraction, premium);
    }

    function _addFractionalPremium(uint256 fraction, uint256 premium) internal pure returns (uint256) {
        if (fraction & (1 << 0) != 0) premium = (premium * bit1) / PRECISION;
        if (fraction & (1 << 1) != 0) premium = (premium * bit2) / PRECISION;
        if (fraction & (1 << 2) != 0) premium = (premium * bit3) / PRECISION;
        if (fraction & (1 << 3) != 0) premium = (premium * bit4) / PRECISION;
        if (fraction & (1 << 4) != 0) premium = (premium * bit5) / PRECISION;
        if (fraction & (1 << 5) != 0) premium = (premium * bit6) / PRECISION;
        if (fraction & (1 << 6) != 0) premium = (premium * bit7) / PRECISION;
        if (fraction & (1 << 7) != 0) premium = (premium * bit8) / PRECISION;
        if (fraction & (1 << 8) != 0) premium = (premium * bit9) / PRECISION;
        if (fraction & (1 << 9) != 0) premium = (premium * bit10) / PRECISION;
        if (fraction & (1 << 10) != 0) premium = (premium * bit11) / PRECISION;
        if (fraction & (1 << 11) != 0) premium = (premium * bit12) / PRECISION;
        if (fraction & (1 << 12) != 0) premium = (premium * bit13) / PRECISION;
        if (fraction & (1 << 13) != 0) premium = (premium * bit14) / PRECISION;
        if (fraction & (1 << 14) != 0) premium = (premium * bit15) / PRECISION;
        if (fraction & (1 << 15) != 0) premium = (premium * bit16) / PRECISION;
        return premium;
    }
}
