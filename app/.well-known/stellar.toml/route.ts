import { ACCOUNTS, CONTRACTS, CUSTOM_DOMAIN, GLG_ISSUER, REPO_URL } from "@/lib/deployment";

export const dynamic = "force-static";

const toml = `# GeoLedger Full Orbit - Stellar Testnet (Protocol 30)
NETWORK_PASSPHRASE="Test SDF Network ; September 2015"
HORIZON_URL="https://horizon-testnet.stellar.org"
ACCOUNTS=[
  "${GLG_ISSUER}",
  "${ACCOUNTS.treasury}",
  "${ACCOUNTS.fee_pool}",
  "${ACCOUNTS.sponsor}",
]

[DOCUMENTATION]
ORG_NAME="GeoLedger"
ORG_URL="https://${CUSTOM_DOMAIN}"
ORG_GITHUB="${REPO_URL}"
ORG_DESCRIPTION="Institutional RWA gold protocol on Stellar. 1 GLG = 1 gram of fine gold, backed by locked, RFID-traced gold."

[[CURRENCIES]]
code="GLG"
issuer="${GLG_ISSUER}"
contract="${CONTRACTS.glgSac}"
display_decimals=7
name="GeoLedger Gold"
desc="Testnet gram-denominated gold asset. Supply is capped by locked pure gold and an external Proof of Reserves attestation."
conditions="Issued on Stellar Testnet for demonstration. AUTH_REQUIRED: holder trustlines are authorized by the issuer."
is_asset_anchored=true
anchor_asset_type="commodity"
anchor_asset="gram of fine gold"
fixed_number=0
status="test"
`;

export function GET() {
  return new Response(toml, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
