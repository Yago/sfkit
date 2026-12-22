#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only. Adapted by sfkit (https://github.com/Yago/sfkit) from the zazencodes software-factory-claude-code-v2.
# The repo's checks. Exit 0 only when the branch is fit to review.
#
# The gate runs this script from the main checkout with the job's worktree as
# the working directory. Keep it fast, deterministic and non-interactive: no
# watch modes, no prompts, nothing that rewrites files.
set -euo pipefail

# TODO(sfkit): replace with the project's own install, lint, typecheck, test and build commands,
# the ones CI runs. For example:
#   npm ci
#   npm run lint
#   npm run typecheck
#   npm test
#   npm run build
echo "factory/checks.sh: not configured yet" >&2
exit 1
