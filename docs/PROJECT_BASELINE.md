# MINI POS baseline represented in the tracker

This note records the structure and progress assumptions extracted from the uploaded `sistem kasir.zip` materials. It is a project-tracker scope note, not an independent runtime audit of the live Git repository.

## System architecture

- One shared Bash backend/business-logic layer.
- Two interfaces: a CLI terminal interface and a Web GUI built with HTML/CSS/JavaScript.
- The Web GUI communicates through Apache CGI at `/cgi-bin/api.cgi`; the CGI adapter calls the same Bash API routes/modules and shared business logic used by CLI.
- The cashier application database remains MySQL/MariaDB in database `mini_pos`.
- The Vercel deployment in this repository is only the progress-monitoring portal. It does not host the cashier application's Bash CGI runtime.

## Ownership

### Haliq — Core, Auth, Transactions, Dashboard, integration

Owns the system foundation, shared DB/response helpers, one Admin authentication flow, cash transaction flow, dashboard summary, shared Web UI/API client, API router registration, and Apache CGI integration.

### Bahram — Products

Owns product create/list/find/update/soft-delete and CLI Products. Product creation starts with stock 0. Product update does not modify stock or `is_active`; delete is soft delete. Products API/Web and integration tests remain separate checklist items.

### Rafis — Inventory

Owns stock add, manual issue, adjustment, stock listing, and movement audit. Stock changes must be atomic with `stock_movements` writes, cannot make stock negative, and should preserve before/after quantities. Manual Inventory work must not create SALE movements; sale movements belong to Transactions.

### Hasan — History

Owns read-only transaction list/filter/detail. History uses `transactions` and `transaction_details` snapshots. It must not edit or delete transactions.

### Haikal — Reports

Owns read-only daily report. Revenue is based on `SUM(transactions.total)`; transaction count uses transaction IDs; units sold are summed from detail quantities without duplicating totals through joins. No separate report business table is required.

## Baseline summarized in the source documents

The uploaded project guide describes basic Core/Auth/Transactions/Dashboard implementations, Products Bash business logic and CLI, and a basic Web login/dashboard/transactions surface. The current Products Web/API work is still listed as TODO. Inventory, History, and Reports are still placeholders/TODO. The CLI menu has Products and Transactions available while Inventory/History/Reports still require activation after module delivery. The Web API router currently covers auth login/me/logout, dashboard summary, and transaction creation; module routes for Products/Inventory/History/Reports remain to be integrated. Apache CGI still requires final runtime verification on Linux/Ubuntu.

The tracker seeds existing-but-not-yet-fully-verified implementation as **Review**, integration work as **In progress** where the source indicates it has started, and placeholders as **To do**. It deliberately does not mark tasks Done without definition-of-done evidence and runtime tests.

## Definition of done represented by task criteria

A module is not done merely because a shell file or HTML page exists. The checklist requires functional Bash business logic, a CLI entry point where applicable, a matching API route and router registration, corresponding Web page/JavaScript, consistent database contract, validation/error handling, relevant tests, and final integration/runtime checks. `bash -n` validates syntax only; it is not a substitute for database or Apache CGI integration tests.

## Team environment notes from the source documents

Development environments include Ubuntu/Linux for Apache CGI runtime and Windows 11 with Git Bash/Laragon for team development and MySQL testing. CLI tests can run in Git Bash, but CGI deployment verification must be done in a Linux/Ubuntu-compatible Apache environment or WSL2 with Apache configured.
