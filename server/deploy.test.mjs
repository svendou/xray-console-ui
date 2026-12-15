import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'

const script = readFileSync(new URL('../scripts/deploy-personal-vpn.sh', import.meta.url), 'utf8')
const linux = { skip: process.platform !== 'linux' }

// Run only the named functions with disposable files and simulated service actions.
function run(functions, body) {
  const definitions = functions.map(name => {
    const start = script.indexOf('\n' + name + '() {')
    assert.ok(start > 0)
    return script.slice(start, script.indexOf('\n}', start) + 2)
  })
  return spawnSync('bash', ['-eu'], { encoding: 'utf8', input: [
    'WORK_DIR=$(mktemp -d)', 'trap \'rm -rf -- "$WORK_DIR"\' EXIT', ...definitions, body,
  ].join('\n') })
}

test('backup keeps nested paths and modes for both installers', linux, () => {
  const result = run(['backup_file'], `
    cd /
    file="$WORK_DIR/usr/local/lib/personal-vpn-stack/mtg"
    mkdir -p "$(dirname "$file")"
    printf sample > "$file"
    chmod 751 "$file"
    for backup in "$WORK_DIR/mt-backup" "$WORK_DIR/backup"; do
      backup_file "$file" "$backup"
      backup_file "$file.missing" "$backup"
      cmp "$file" "$backup$file"
      test "$(stat -c %a "$backup$file")" = 751
    done
  `)
  assert.equal(result.status, 0, result.stderr)
})

test('required Hy2 failures stop the update and invoke rollback after mutation', linux, () => {
  for (const stage of ['download', 'prepare', 'start']) {
    const result = run(['attempt_hy2', 'die'], `
      rollback() { printf restored; }
      MT_TRANSACTION=0
      HY2_REQUIRED=1
      INSTALL_TRANSACTION=${stage === 'download' ? 0 : 1}
      if ! attempt_hy2 ${stage} false; then printf skipped; fi
    `)
    assert.equal(result.status, 1, result.stderr)
    assert.equal(result.stdout, stage === 'download' ? '' : 'restored')
  }
})
