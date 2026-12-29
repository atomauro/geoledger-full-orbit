#!/usr/bin/env bash
# Invokes a contract on Testnet and records the transaction hash.
# usage: invoke.sh <step> <source-identity> <contract-id> <fn> [args...]
set -euo pipefail
export PATH="$HOME/.local/bin:$PATH"
CFG=/workspace/stellar-testnet-keys/stellar-config
LOG=/workspace/stellar-testnet-keys/invoke_log.jsonl
step="$1"; src="$2"; cid="$3"; shift 3
out=$(stellar contract invoke --config-dir "$CFG" --source-account "$src" --network testnet --id "$cid" -- "$@" 2>/tmp/invoke_err.txt) || { cat /tmp/invoke_err.txt; exit 1; }
hash=$(grep -o 'explorer/testnet/tx/[0-9a-f]*' /tmp/invoke_err.txt | head -1 | sed 's#.*/##' || true)
echo "$step => $out  tx=$hash"
python3 - "$step" "$src" "$cid" "$hash" "$out" "$@" <<'PY'
import json, sys
step, src, cid, h, out, *args = sys.argv[1:]
with open("/workspace/stellar-testnet-keys/invoke_log.jsonl", "a") as f:
    f.write(json.dumps({"step": step, "source": src, "contract": cid, "hash": h, "result": out, "args": args}) + "\n")
PY
