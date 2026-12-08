// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice Hostile / non-standard ERC-721 doubles for SoukBarter tests.

/// @dev transferFrom returns nothing and never checks approval (old CryptoKitties-style); ownerOf is honest.
contract NoReturnERC721 {
    mapping(uint256 => address) public ownerOf;
    mapping(uint256 => address) public getApproved;

    function supportsInterface(bytes4 id) external pure returns (bool) {
        return id == 0x80ac58cd || id == 0x01ffc9a7;
    }

    function mint(address to, uint256 id) external {
        ownerOf[id] = to;
    }

    function approve(address to, uint256 id) external {
        require(msg.sender == ownerOf[id], "not owner");
        getApproved[id] = to;
    }

    function transferFrom(address from, address to, uint256 id) external {
        require(ownerOf[id] == from, "wrong from");
        require(msg.sender == from || msg.sender == getApproved[id], "not approved");
        ownerOf[id] = to;
        delete getApproved[id];
    }
}

/// @dev Claims ERC-721, reports approval, but transferFrom silently does nothing.
contract FakeTransferERC721 {
    mapping(uint256 => address) public ownerOf;
    mapping(uint256 => address) public getApproved;

    function supportsInterface(bytes4 id) external pure returns (bool) {
        return id == 0x80ac58cd;
    }

    function mint(address to, uint256 id) external {
        ownerOf[id] = to;
    }

    function approve(address to, uint256 id) external {
        getApproved[id] = to;
    }

    function transferFrom(address, address, uint256) external {}
}

/// @dev transferFrom returns false instead of reverting.
contract FalseReturnERC721 {
    mapping(uint256 => address) public ownerOf;
    mapping(uint256 => address) public getApproved;

    function supportsInterface(bytes4 id) external pure returns (bool) {
        return id == 0x80ac58cd;
    }

    function mint(address to, uint256 id) external {
        ownerOf[id] = to;
    }

    function approve(address to, uint256 id) external {
        getApproved[id] = to;
    }

    function transferFrom(address, address, uint256) external pure returns (bool) {
        return false;
    }
}

/// @dev Not an ERC-721: supportsInterface says no.
contract NotErc721 {
    function supportsInterface(bytes4) external pure returns (bool) {
        return false;
    }
}

interface IBarterReenter {
    function fill(uint256 id, bytes calldata) external payable;
}

/// @dev On transferFrom, calls back into the barter contract with arbitrary calldata (set by the test).
contract ReentrantERC721 {
    mapping(uint256 => address) public ownerOf;
    mapping(uint256 => address) public getApproved;
    address public target;
    bytes public payload;
    bool public reentryReverted;
    bytes public reentryError;

    function supportsInterface(bytes4 id) external pure returns (bool) {
        return id == 0x80ac58cd;
    }

    function mint(address to, uint256 id) external {
        ownerOf[id] = to;
    }

    function approve(address to, uint256 id) external {
        getApproved[id] = to;
    }

    function arm(address t, bytes calldata p) external {
        target = t;
        payload = p;
    }

    function transferFrom(address from, address to, uint256 id) external {
        require(ownerOf[id] == from, "wrong from");
        ownerOf[id] = to;
        delete getApproved[id];
        if (target != address(0)) {
            (bool ok, bytes memory err) = target.call(payload);
            reentryReverted = !ok;
            reentryError = err;
            require(!ok, "reentry succeeded");
        }
    }
}
