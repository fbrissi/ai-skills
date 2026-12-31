# Upgrading from 1.x

Version 2 replaces the flat rate with the prices of ten carriers.

1. Update the package to 2.0.0.
2. Set the options below in the environment of the checkout.
3. Restart the checkout and compare a few prices with the [carrier list](carriers.md).

| Variable | Use | Example |
| --- | --- | --- |
| `SHIPPING_FUEL_SURCHARGE` | Fuel surcharge added to every price. Take the current percentage from the carrier association. No surcharge when empty. | `7.5` |
| `SHIPPING_DISABLED_CARRIERS` | Codes of the carriers you have no contract with, separated by commas. | `heron,ibis` |

`quote(parcel)` still returns the lowest price. Use `quotes(parcel, settings)` for all offers. Both leave out carriers that do not take the parcel, and `quote` raises `UnsupportedParcel` when none is left.
