---
name: Perfumery POS and Store
description: Shared inventory and retail operations for a single perfumery branch.
colors:
  plum: "#342143"
  plum-deep: "#24152f"
  ink: "#271b35"
  lime-label: "#d7ed72"
  paper: "#f5f4f1"
  white: "#ffffff"
  line: "#dedbdc"
  muted-ink: "#5e5268"
  rose: "#e8c2c0"
  mint: "#c8d8ca"
  sand: "#d9cbb3"
  lavender: "#dad3e3"
typography:
  display:
    fontFamily: "Arial, Helvetica, sans-serif"
    fontSize: "clamp(2.5rem, 5.3vw, 4.375rem)"
    fontWeight: 650
    lineHeight: 1.02
    letterSpacing: "-0.055em"
  body:
    fontFamily: "Arial, Helvetica, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Arial, Helvetica, sans-serif"
    fontSize: "10px"
    fontWeight: 700
    letterSpacing: "0.15em"
rounded:
  none: "0px"
  circle: "50%"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  xl: "48px"
components:
  button-primary:
    backgroundColor: "{colors.plum}"
    textColor: "{colors.white}"
    rounded: "{rounded.none}"
    height: "42px"
    padding: "0 14px"
  button-store:
    backgroundColor: "{colors.lime-label}"
    textColor: "{colors.plum-deep}"
    rounded: "{rounded.none}"
    height: "48px"
    padding: "0 20px"
  input:
    backgroundColor: "{colors.white}"
    textColor: "{colors.plum-deep}"
    rounded: "{rounded.none}"
    height: "40px"
    padding: "9px 10px"
---

# Design System: Perfumery POS and Store

## Overview

The storefront and staff panel share a precise perfumery-label language: dark plum ink, a high-visibility lime label, pale working surfaces, and compact factual metadata. The store leads with products and availability; the staff surface prioritizes scanability, cash handling, and inventory tasks.

## Colors

Plum (`#342143`) anchors navigation, primary actions, and the storefront's first region. Deep plum (`#24152f`) supports the footer and operations sidebar. Lime (`#d7ed72`) is reserved for primary storefront action, markers, and the illustrated bottle label. Paper, white, and line colors create quiet reading surfaces. Rose, mint, lavender, and sand distinguish product artwork only; they do not imply scent, safety, or availability.

## Typography

Use the system Arial/Helvetica sans-serif stack throughout. Display text is large, tightly tracked, and medium weight; operational data remains compact but legible. Small uppercase tracking is for navigation metadata and labels, never for paragraphs or critical status alone.

## Layout

The storefront uses a split opening composition, then a three-column catalog and a product/cart checkout sequence; at narrow widths the hero stacks and product grid becomes two columns. The operations shell uses a narrow sidebar and open work area; POS and inventory switch to a single column on mobile. Preserve visible stock, price, task status, and primary action when reflowing.

## Elevation & Depth

The system is primarily flat and separated with borders or contrasting surface colors. Product illustrations may use a small, offset shadow to suggest a physical bottle. Do not use decorative halos or stacked floating panels.

## Shapes

Buttons, inputs, and panels use square corners. Circular stamps and user marks are the only recurring round shapes. Borders define controls and table groupings.

## Components

- Primary staff buttons use plum with white text; the primary storefront action uses lime with dark text.
- Inputs are white, square, and clearly bordered. Keep labels visible.
- Product entries show brand, fragrance, presentation, SKU, price, and current stock; alcohol labeling is explicit.
- Status messages use semantic alert/status roles in addition to color.
- Dashboard rows and tables stay dense enough for counter work without hiding essential labels.

## Do's and Don'ts

- Keep factual prices, stock, SKU, package measurements, and order states server-backed.
- Keep synthetic products labeled as demonstrations until replaced with verified inventory.
- Do not invent endorsements, shipping availability, regulatory claims, carrier guides, or payment success.
- Do not use gradients, glass effects, or rounded-card scaffolds as substitutes for hierarchy.
- Preserve the distinct storefront and operations tasks while reusing the same color and type system.
