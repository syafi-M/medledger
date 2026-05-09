// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IMEDToken {
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

contract HospitalBillingSettlement {
    enum InvoiceStatus {
        None,
        Registered,
        Paid
    }

    struct InvoiceRecord {
        string invoiceId;
        bytes32 invoiceHash;
        address payer;
        address receiver;
        uint256 amountMed;
        InvoiceStatus status;
    }

    address public owner;
    IMEDToken public immutable medToken;
    mapping(bytes32 => InvoiceRecord) private invoices;

    event InvoiceRegistered(
        string invoiceId,
        bytes32 indexed invoiceHash,
        address indexed payer,
        address receiver,
        uint256 amountMed
    );

    event InvoicePaid(
        string invoiceId,
        bytes32 indexed invoiceHash,
        address indexed payer,
        address receiver,
        uint256 amountMed
    );

    modifier onlyOwner() {
        require(msg.sender == owner, "owner only");
        _;
    }

    constructor(address tokenAddress) {
        owner = msg.sender;
        medToken = IMEDToken(tokenAddress);
    }

    function registerInvoice(
        string calldata invoiceId,
        bytes32 invoiceHash,
        address payer,
        address receiver,
        uint256 amountMed
    ) external onlyOwner {
        bytes32 key = _invoiceKey(invoiceId);
        require(invoices[key].status == InvoiceStatus.None, "invoice exists");

        invoices[key] = InvoiceRecord({
            invoiceId: invoiceId,
            invoiceHash: invoiceHash,
            payer: payer,
            receiver: receiver,
            amountMed: amountMed,
            status: InvoiceStatus.Registered
        });

        emit InvoiceRegistered(invoiceId, invoiceHash, payer, receiver, amountMed);
    }

    function payInvoice(string calldata invoiceId) external {
        bytes32 key = _invoiceKey(invoiceId);
        InvoiceRecord storage record = invoices[key];

        require(record.status == InvoiceStatus.Registered, "invoice not payable");
        require(msg.sender == record.payer, "payer only");
        require(medToken.transferFrom(msg.sender, record.receiver, record.amountMed), "transfer failed");

        record.status = InvoiceStatus.Paid;

        emit InvoicePaid(invoiceId, record.invoiceHash, record.payer, record.receiver, record.amountMed);
    }

    function getInvoice(string calldata invoiceId) external view returns (InvoiceRecord memory) {
        return invoices[_invoiceKey(invoiceId)];
    }

    function _invoiceKey(string memory invoiceId) internal pure returns (bytes32) {
        return keccak256(bytes(invoiceId));
    }
}
