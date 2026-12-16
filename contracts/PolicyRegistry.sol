// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title SpendGate PolicyRegistry (BNB Chain)
/// @notice Anchors sealed owner policies and gate verdicts on BNB Chain without
///         disclosing them. Only hashes go on-chain:
///         - policyCommitment = keccak256(sealed policy JSON || owner salt)
///         - intentHash       = keccak256(payment intent JSON || agent salt)
///         - receiptHash      = keccak256(intent || verdict || timestamp)
///         Budgets, allowlists, amounts and destinations never touch the chain.
///         The owner can later prove to an auditor exactly which policy was in
///         force (reveal policy + salt, hash must match the commitment), while
///         the public — and the agent — learn only that a verdict happened.
contract PolicyRegistry {
    enum Decision { ALLOW, REVIEW, BLOCK }

    struct Policy {
        address owner;
        address agent;
        bytes32 commitment;
        bool frozen;
        uint64 createdAt;
        uint64 verdictCount;
    }

    uint256 public policyCount;
    mapping(uint256 => Policy) public policies;

    event PolicyRegistered(uint256 indexed policyId, address indexed owner, address indexed agent, bytes32 commitment);
    event PolicyFrozen(uint256 indexed policyId, bool frozen);
    event VerdictRecorded(
        uint256 indexed policyId,
        bytes32 intentHash,
        Decision decision,
        bytes32 receiptHash,
        uint64 timestamp
    );

    error NotOwner();
    error UnknownPolicy();
    error ZeroCommitment();

    /// @notice Register a sealed policy. `commitment` is a hash; the policy
    ///         itself (budget, allowlist, thresholds) stays off-chain.
    function registerPolicy(address agent, bytes32 commitment) external returns (uint256 policyId) {
        if (commitment == bytes32(0)) revert ZeroCommitment();
        policyId = ++policyCount;
        policies[policyId] = Policy({
            owner: msg.sender,
            agent: agent,
            commitment: commitment,
            frozen: false,
            createdAt: uint64(block.timestamp),
            verdictCount: 0
        });
        emit PolicyRegistered(policyId, msg.sender, agent, commitment);
    }

    /// @notice Owner kill-switch. A frozen policy makes the gate BLOCK every
    ///         intent; the freeze itself is public so the agent cannot claim
    ///         it never happened.
    function setFrozen(uint256 policyId, bool frozen) external {
        Policy storage p = _policy(policyId);
        if (msg.sender != p.owner) revert NotOwner();
        p.frozen = frozen;
        emit PolicyFrozen(policyId, frozen);
    }

    /// @notice Anchor one gate verdict. Hashes only — no amount, destination
    ///         or reason text is stored, so the audit trail cannot be mined
    ///         for the owner's budget or vendor list.
    function recordVerdict(uint256 policyId, bytes32 intentHash, Decision decision, bytes32 receiptHash) external {
        Policy storage p = _policy(policyId);
        if (msg.sender != p.owner && msg.sender != p.agent) revert NotOwner();
        p.verdictCount += 1;
        emit VerdictRecorded(policyId, intentHash, decision, receiptHash, uint64(block.timestamp));
    }

    /// @notice Verify a revealed policy against its on-chain commitment.
    ///         Used by auditors: owner reveals policy JSON + salt off-chain,
    ///         anyone can check the hash matches what was registered.
    function verifyCommitment(uint256 policyId, bytes calldata sealedPolicy, bytes32 salt) external view returns (bool) {
        return keccak256(abi.encodePacked(sealedPolicy, salt)) == _policy(policyId).commitment;
    }

    function _policy(uint256 policyId) internal view returns (Policy storage p) {
        p = policies[policyId];
        if (p.owner == address(0)) revert UnknownPolicy();
    }
}
