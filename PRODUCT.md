# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Staff at a single perfumería in Tapachula use the POS to sell, manage cash, and maintain inventory. Store customers browse the same catalog online and may request delivery across Mexico.

## Product Purpose

Keep the physical counter and online store on one authoritative inventory and sales system. Success means a staff member can complete an auditable cash sale and an online customer cannot reserve more stock than is available.

## Positioning

One server-side stock ledger backs both the storefront and the point of sale; online reservations and counter sales compete for the same inventory transactionally.

## Operating Context

One branch in Tapachula, Chiapas, Mexico (postal code 30700). Staff use the panel at the counter; customers may use the storefront on mobile or desktop. The catalog can contain perfumes with or without alcohol. Shipping is national in intent, subject to carrier coverage and product acceptance.

## Capabilities and Constraints

- Catalog records support brand, fragrance, presentation/volume, SKU, barcode, MXN price/cost, optional image, stock, low-stock threshold, alcohol flag, and measured package attributes.
- Staff roles are administrator, manager, and cashier. POS, register, inventory adjustments, cash returns, pending online orders, and audit records are server-backed.
- POS requires an online connection. There is no local sales queue or offline stock authority.
- The online flow can record a pending order and temporary stock hold. It does not collect money, quote shipping, promise delivery, or automatically fulfill an order.
- Online order intake is disabled until a reviewed HTTPS privacy notice and version are configured and the customer explicitly accepts it.
- Payment provider and fees, carrier acceptance and parcel dimensions, PAC, issuer data, tax treatment, and commercial catalog/prices are undecided. No live provider integration or fiscal certification is claimed.
- Perfumes with alcohol require written carrier approval before any shipping guide may be created.
- Hosting must be publicly reachable over HTTPS; the development database is not a production hosting plan.

## Evidence on Hand

The user supplied the operating location, one-branch scope, POS/storefront needs, and integration constraints. There are no verified product records, commercial prices, brand assets, product photos, payment/carrier accounts, written alcohol-shipping approvals, or PAC credentials. Optional seed products are synthetic and visibly labeled as demonstration content.

## Product Principles

- Keep all sales and reservations on the same authoritative stock ledger.
- Never represent a pending request as paid, shipped, or fiscally certified.
- Make stock movement, cash, and staff actions traceable.
- Require measured parcel data and explicit approval for restricted products.
- Do not collect or store payment-card numbers or CVV.

## Accessibility & Inclusion

The responsive web interface uses Spanish (Mexico), semantic controls, keyboard focus visibility, explicit form labels, and status/error announcements. No additional product-specific accessibility standard was supplied.
