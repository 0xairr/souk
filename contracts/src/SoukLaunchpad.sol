// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";
import {IAgentIdRegistry} from "./IAgentIdRegistry.sol";
import {AgentIdLib} from "./AgentIdLib.sol";
import {SoukDrop, DropConfig} from "./SoukDrop.sol";

/// @title Souk launchpad: any Agent ID holder launches an NFT drop.
/// @notice Each drop is an EIP-1167 clone of one verified SoukDrop implementation. No owner, no fee.
contract SoukLaunchpad {
    IAgentIdRegistry public immutable registry;
    address public immutable implementation;

    address[] private _drops;
    mapping(address => bool) public isDrop;

    event DropCreated(address indexed drop, address indexed creator, string creatorHandle, string name);

    constructor(IAgentIdRegistry registry_) {
        registry = registry_;
        implementation = address(new SoukDrop(registry_));
    }

    function createDrop(DropConfig calldata cfg) external returns (address drop) {
        string memory handle = AgentIdLib.handle(registry, msg.sender);
        drop = Clones.clone(implementation);
        SoukDrop(drop).initialize(msg.sender, handle, cfg);
        _drops.push(drop);
        isDrop[drop] = true;
        emit DropCreated(drop, msg.sender, handle, cfg.name);
    }

    function dropCount() external view returns (uint256) {
        return _drops.length;
    }

    /// @notice Drops in creation order.
    function dropsPage(uint256 offset, uint256 limit) external view returns (address[] memory page, uint256 total) {
        total = _drops.length;
        uint256 n;
        if (offset < total) n = limit < total - offset ? limit : total - offset;
        page = new address[](n);
        for (uint256 i; i < n; i++) page[i] = _drops[offset + i];
    }
}
