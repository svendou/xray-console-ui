#!/bin/sh
set -eu
umask 077

[ "$(uname -s)" = Linux ] || { echo '此安装脚本只能在 Linux 上运行。' >&2; exit 1; }
[ "$(id -u)" = 0 ] || { echo '请以 root 运行安装脚本。' >&2; exit 1; }

APP_DIR=${XRAY_CONSOLE_APP_DIR:-/opt/xray-console-ui}
VERSION=${XRAY_CONSOLE_VERSION:-latest}
RELEASE_URL=${XRAY_CONSOLE_RELEASE_URL:-}
RELEASE_BASE_URL=${XRAY_CONSOLE_RELEASE_BASE_URL:-https://github.com/svendou/xray-console-ui/releases/download}
LATEST_RELEASE_URL=${XRAY_CONSOLE_LATEST_URL:-https://api.github.com/repos/svendou/xray-console-ui/releases/latest}
ACTION=${1:-menu}
SOURCE=${XRAY_CONSOLE_SOURCE:-direct}

die() {
  echo "$1" >&2
  exit 1
}

case "$APP_DIR" in
  /*) ;;
  *) die 'XRAY_CONSOLE_APP_DIR 必须是绝对路径。' ;;
esac
case "$VERSION" in
  ''|*[!A-Za-z0-9._-]*) die 'XRAY_CONSOLE_VERSION 包含无效字符。' ;;
esac

panel_exists() {
  [ -f "$APP_DIR/.xray-console-ui-release" ] || { [ -f "$APP_DIR/package.json" ] && [ -f "$APP_DIR/scripts/setup-panel.sh" ]; }
}

service_action() {
  command=$1
  if [ -d /run/systemd/system ] && command -v systemctl >/dev/null 2>&1; then
    systemctl "$command" xray-console-ui
  elif command -v rc-service >/dev/null 2>&1; then
    rc-service xray-console-ui "$command"
  else
    die '未找到 systemd 或 OpenRC 服务管理器。'
  fi
}

show_deploy_script() {
  script="$APP_DIR/scripts/deploy-personal-vpn.sh"
  if [ -f "$script" ]; then
    if command -v less >/dev/null 2>&1; then less "$script"; else cat "$script"; fi
    return 0
  fi
  command -v curl >/dev/null 2>&1 || die '查看远程脚本需要 curl。'
  if command -v less >/dev/null 2>&1; then
    curl -fsSL https://raw.githubusercontent.com/svendou/xray-console-ui/main/scripts/deploy-personal-vpn.sh | less
  else
    curl -fsSL https://raw.githubusercontent.com/svendou/xray-console-ui/main/scripts/deploy-personal-vpn.sh
  fi
}

run_deploy_script() {
  script="$APP_DIR/scripts/deploy-personal-vpn.sh"
  temporary=''
  if [ ! -f "$script" ]; then
    command -v curl >/dev/null 2>&1 || die '无图形化安装需要 curl。'
    temporary=$(mktemp)
    script="$temporary"
    curl -fsSL https://raw.githubusercontent.com/svendou/xray-console-ui/main/scripts/deploy-personal-vpn.sh -o "$script" ||
      { rm -f "$temporary"; die '部署脚本下载失败。'; }
    chmod 700 "$script"
  fi
  if bash "$script"; then
    result=0
  else
    result=$?
  fi
  [ -n "$temporary" ] && rm -f "$temporary"
  return "$result"
}

menu_tty=/dev/tty
menu_stty=''
menu_restore() {
  if [ -n "$menu_stty" ]; then
    stty "$menu_stty" < "$menu_tty" 2>/dev/null || true
    menu_stty=''
  fi
}
arrow_menu() {
  menu_title=$1
  shift
  [ -r "$menu_tty" ] || die '当前终端不支持上下键菜单，请传入命令参数。'
  menu_stty=$(stty -g < "$menu_tty") || die '无法读取终端状态。'
  stty -icanon -echo < "$menu_tty" || die '无法启用上下键菜单。'
  trap 'menu_restore; exit 130' INT TERM HUP
  menu_index=0
  menu_count=$#
  while :; do
    printf '%s[2J%s[H' "$(printf '')" "$(printf '')"
    printf '%s

' "$menu_title"
    menu_item_index=0
    for menu_item do
      if [ "$menu_item_index" -eq "$menu_index" ]; then
        printf '  %s[36m> %s%s[0m
' "$(printf '')" "$menu_item" "$(printf '')"
      else
        printf '    %s
' "$menu_item"
      fi
      menu_item_index=$((menu_item_index + 1))
    done
    printf '
↑/↓ 选择，Enter 确认，q 退出
'
    menu_key=$(dd if="$menu_tty" bs=1 count=1 2>/dev/null || true)
    case "$menu_key" in
      ''|$(printf '
')|$(printf '
'))
        MENU_SELECTION=$menu_index
        menu_restore
        trap - INT TERM HUP
        return 0
        ;;
      q|Q)
        menu_restore
        trap - INT TERM HUP
        return 1
        ;;
      k|K)
        menu_index=$(( (menu_index + menu_count - 1) % menu_count ))
        ;;
      j|J)
        menu_index=$(( (menu_index + 1) % menu_count ))
        ;;
      "$(printf '')")
        menu_sequence=$(dd if="$menu_tty" bs=1 count=2 2>/dev/null || true)
        case "$menu_sequence" in
          '[A'|OA) menu_index=$(( (menu_index + menu_count - 1) % menu_count )) ;;
          '[B'|OB) menu_index=$(( (menu_index + 1) % menu_count )) ;;
        esac
        ;;
    esac
  done
}

show_panel_menu() {
  arrow_menu 'Xray Console UI 面板管理'     '安装面板'     '更新面板'     '停止面板'     '查看部署脚本'     '查看面板状态'     '卸载面板'     '返回上一级' || exit 0
  case "$MENU_SELECTION" in
    0) ACTION=install ;;
    1) ACTION=update ;;
    2) ACTION=stop ;;
    3) ACTION=script ;;
    4) ACTION=status ;;
    5) ACTION=uninstall ;;
    6) show_menu ;;
  esac
}

show_menu() {
  arrow_menu 'Xray Console UI 安装器'     '无图形化安装（使用 deploy-personal-vpn.sh）'     'Xray Console UI 面板管理'     '退出' || exit 0
  case "$MENU_SELECTION" in
    0) ACTION=deploy ;;
    1) show_panel_menu ;;
    2) exit 0 ;;
  esac
}


[ "$ACTION" = menu ] && show_menu
case "$ACTION" in
  deploy|install|update|stop|script|status|uninstall) ;;
  *) die '用法：install.sh [deploy|install|update|stop|script|status|uninstall]。' ;;
esac

if [ "$ACTION" = deploy ]; then
  run_deploy_script
  exit $?
fi

if [ "$ACTION" = stop ]; then
  service_action stop
  echo 'Xray Console UI 已停止。'
  exit 0
fi
if [ "$ACTION" = status ]; then
  service_action status
  exit 0
fi
if [ "$ACTION" = script ]; then
  show_deploy_script
  exit 0
fi
if [ "$ACTION" = uninstall ]; then
  panel_exists || die "$APP_DIR 尚未安装。"
  printf '确认卸载 Xray Console UI 面板及其配置？输入 yes 继续：'
  read -r confirmation
  [ "$confirmation" = yes ] || { echo '已取消卸载。'; exit 0; }
  service_action stop >/dev/null 2>&1 || true
  if [ -d /run/systemd/system ] && command -v systemctl >/dev/null 2>&1; then
    systemctl disable xray-console-ui >/dev/null 2>&1 || true
    rm -f /etc/systemd/system/xray-console-ui.service
    systemctl daemon-reload
  elif command -v rc-service >/dev/null 2>&1; then
    rc-update del xray-console-ui default >/dev/null 2>&1 || true
    rm -f /etc/init.d/xray-console-ui
  fi
  rm -rf "$APP_DIR" /etc/xray-console-ui /root/xray-console-ui-password
  echo 'Xray Console UI 面板已卸载。代理节点组件和手工部署的服务不受影响。'
  exit 0
fi
if [ "$ACTION" = install ] && panel_exists; then
  die "$APP_DIR 已安装，请选择 update 更新面板。"
fi
if [ "$ACTION" = update ] && ! panel_exists; then
  die "$APP_DIR 尚未安装，请选择 install 安装面板。"
fi

PACKAGE_MANAGER=

detect_package_manager() {
  [ -n "$PACKAGE_MANAGER" ] && return 0
  if command -v apt-get >/dev/null 2>&1; then PACKAGE_MANAGER=apt
  elif command -v dnf >/dev/null 2>&1; then PACKAGE_MANAGER=dnf
  elif command -v yum >/dev/null 2>&1; then PACKAGE_MANAGER=yum
  elif command -v apk >/dev/null 2>&1; then PACKAGE_MANAGER=apk
  elif command -v pacman >/dev/null 2>&1; then PACKAGE_MANAGER=pacman
  elif command -v zypper >/dev/null 2>&1; then PACKAGE_MANAGER=zypper
  else die '无法识别 Linux 包管理器，请手动安装 Node.js 22.12+。'
  fi
}

install_base_dependencies() {
  if command -v curl >/dev/null 2>&1 && command -v tar >/dev/null 2>&1; then return 0; fi
  detect_package_manager
  case "$PACKAGE_MANAGER" in
    apt)
      apt-get update
      DEBIAN_FRONTEND=noninteractive apt-get install -y ca-certificates curl tar
      ;;
    dnf) dnf install -y ca-certificates curl tar ;;
    yum) yum install -y ca-certificates curl tar ;;
    apk) apk add --no-cache ca-certificates curl tar ;;
    pacman) pacman -Sy --noconfirm ca-certificates curl tar ;;
    zypper) zypper --non-interactive install --no-recommends ca-certificates curl tar ;;
  esac
}

node_version_ok() {
  NODE_BIN=$(command -v node 2>/dev/null) || return 1
  "$NODE_BIN" -e 'const [major, minor] = process.versions.node.split(".").map(Number); if (major < 22 || (major === 22 && minor < 12)) process.exit(1)' >/dev/null 2>&1
}

install_node() {
  detect_package_manager
  case "$PACKAGE_MANAGER" in
    apt)
      apt-get update
      DEBIAN_FRONTEND=noninteractive apt-get install -y ca-certificates curl
      curl -fsSL https://deb.nodesource.com/setup_22.x | sh -
      DEBIAN_FRONTEND=noninteractive apt-get install -y nodejs
      ;;
    dnf|yum)
      curl -fsSL https://rpm.nodesource.com/setup_22.x | sh -
      if [ "$PACKAGE_MANAGER" = dnf ]; then dnf install -y nodejs
      else yum install -y nodejs
      fi
      ;;
    apk) apk add --no-cache nodejs ;;
    pacman) pacman -Sy --noconfirm nodejs ;;
    zypper) zypper --non-interactive install --no-recommends nodejs ;;
  esac
}

TEMP_DIR=$(mktemp -d)
cleanup() { rm -rf "$TEMP_DIR"; }
trap cleanup EXIT HUP INT TERM

verified_download() {
  target=$1
  digest=$2
  shift 2
  for url do
    printf '下载源 %s\n' "$(printf '%s' "$url" | cut -d/ -f3)"
    if curl --proto '=https' --connect-timeout 5 --max-time 120 -fsSL "$url" -o "$target" &&
       printf '%s  %s\n' "$digest" "$target" | sha256sum -c -; then
      return 0
    fi
    echo '下载或校验失败，尝试下一来源。' >&2
  done
  return 1
}

install_cn_node() {
  [ ! -f /etc/alpine-release ] || return 1
  case "$(uname -m)" in
    x86_64) arch=x64; sha=041b90ba23e6cdf953295aa9eb437e4eba1e161eb492d52b63c1860ae428a463 ;;
    aarch64|arm64) arch=arm64; sha=c43161714546e5d65752727747aa2cec49248b03429bc26d406a8c1b097cee85 ;;
    *) return 1 ;;
  esac
  name=node-v22.24.0-linux-$arch
  verified_download "$TEMP_DIR/node.tgz" "$sha" \
    "https://npmmirror.com/mirrors/node/v22.24.0/$name.tar.gz" \
    "https://nodejs.org/dist/v22.24.0/$name.tar.gz" || return 1
  tar -xzf "$TEMP_DIR/node.tgz" -C "$TEMP_DIR" "$name/bin/node" || return 1
  "$TEMP_DIR/$name/bin/node" --version || return 1
  mkdir -p /opt/xray-console-runtime/bin || return 1
  install -m 755 "$TEMP_DIR/$name/bin/node" /opt/xray-console-runtime/bin/node || return 1
  export PATH="/opt/xray-console-runtime/bin:$PATH"
}

install_base_dependencies
if ! node_version_ok && [ -x /opt/xray-console-runtime/bin/node ]; then
  export PATH="/opt/xray-console-runtime/bin:$PATH"
fi
if ! node_version_ok; then
  echo '正在安装或升级 Node.js 22.12+…'
  if [ "$SOURCE" = cn ]; then install_cn_node || install_node
  else install_node
  fi
fi
node_version_ok || die '自动安装后仍未找到 Node.js 22.12+，请手动安装后重试。'

if [ "$SOURCE" = cn ] && [ -z "$RELEASE_URL${XRAY_CONSOLE_RELEASE_BASE_URL:-}${XRAY_CONSOLE_LATEST_URL:-}${XRAY_CONSOLE_CHECKSUM_URL:-}" ] &&
   { [ "$VERSION" = latest ] || [ "$VERSION" = v0.5.2 ]; }; then
  pin=123a49a8a2f68f1799b78fa29db2af92431b6743e1f469b634c1336c9c9699cc
  if [ "$VERSION" = latest ]; then
    metadata=$(curl --max-time 5 -fsSL "$LATEST_RELEASE_URL" | "$NODE_BIN" -e '
      try {
        const release=JSON.parse(require("node:fs").readFileSync(0,"utf8"))
        const asset=release.assets.find(a=>a.name==="xray-console-ui.tar.gz")
        if (/^v\d+\.\d+\.\d+$/.test(release.tag_name) && /^sha256:[a-f0-9]{64}$/.test(asset.digest))
          console.log(release.tag_name+" "+asset.digest.slice(7))
      } catch { process.exitCode=1 }
    ' || true)
    if [ -n "$metadata" ]; then
      VERSION=${metadata% *}
      pin=${metadata#* }
    else
      VERSION=v0.5.2
      echo '官方版本信息不可用，回退到已校验版本 v0.5.2。'
    fi
    if [ -f "$APP_DIR/package.json" ]; then
      "$NODE_BIN" -e '
        const current=require(process.argv[1]).version.split(".").map(Number)
        const target=process.argv[2].slice(1).split(".").map(Number)
        for(let i=0;i<3;i++) if(current[i]!==target[i]) process.exit(current[i]>target[i]?1:0)
      ' "$APP_DIR/package.json" "$VERSION" || die '本机版本更高或无法确认版本，停止更新。'
    fi
  fi
  echo "正在通过国内源下载面板 $VERSION"
  package="$RELEASE_BASE_URL/$VERSION/xray-console-ui.tar.gz"
  verified_download "$TEMP_DIR/xray-console-ui.tar.gz" "$pin" \
    "https://gh-proxy.com/$package" "https://ghproxy.net/$package" "$package" || die '所有发布包来源均不可用或校验失败。'
else
  # Direct downloads and explicit custom sources retain the upstream checksum flow.
if [ -z "$RELEASE_URL" ]; then
  if [ "$VERSION" = latest ]; then
    latest_json=$(curl -fsSL -H 'Accept: application/vnd.github+json' -H 'User-Agent: xray-console-ui-installer' "$LATEST_RELEASE_URL") || die '无法获取 GitHub 最新 Release。'
    VERSION=$(printf '%s' "$latest_json" | "$NODE_BIN" -e 'let s=""; process.stdin.on("data", chunk => s += chunk).on("end", () => process.stdout.write(JSON.parse(s).tag_name || ""))') || die '无法解析 GitHub 最新 Release。'
    case "$VERSION" in
      v[0-9]*.[0-9]*.[0-9]*) ;;
      *) die 'GitHub 最新 Release 标签无效。' ;;
    esac
  fi
  RELEASE_URL="$RELEASE_BASE_URL/$VERSION/xray-console-ui.tar.gz"
fi
CHECKSUM_URL=${XRAY_CONSOLE_CHECKSUM_URL:-${RELEASE_URL%.tar.gz}.sha256}

echo "正在下载 Xray Console UI 预构建包 $VERSION…"
curl -fL --retry 3 --retry-delay 1 "$RELEASE_URL" -o "$TEMP_DIR/xray-console-ui.tar.gz" || die '预构建发布包下载失败，请先发布 GitHub Release。'
curl -fL --retry 3 --retry-delay 1 "$CHECKSUM_URL" -o "$TEMP_DIR/xray-console-ui.sha256" || die '发布包校验文件下载失败。'
(
  cd "$TEMP_DIR"
  sha256sum -c xray-console-ui.sha256
) || die '预构建发布包校验失败。'
fi

tar -xzf "$TEMP_DIR/xray-console-ui.tar.gz" -C "$TEMP_DIR"
PACKAGE_DIR="$TEMP_DIR/xray-console-ui"
[ -f "$PACKAGE_DIR/dist/index.html" ] || die '发布包缺少 dist/index.html。'
[ -f "$PACKAGE_DIR/server/index.mjs" ] || die '发布包缺少 server/index.mjs。'
[ -f "$PACKAGE_DIR/scripts/setup-panel.sh" ] || die '发布包缺少 scripts/setup-panel.sh。'

if [ -e "$APP_DIR" ]; then
  if [ ! -f "$APP_DIR/.xray-console-ui-release" ]; then
    [ -f "$APP_DIR/package.json" ] && [ -f "$APP_DIR/scripts/setup-panel.sh" ] || die "$APP_DIR 已存在且不是 Xray Console UI 目录，请先处理该目录。"
    echo '检测到旧版源码目录，将覆盖面板运行文件。'
  fi
else
  mkdir -p "$APP_DIR"
fi
cp -a "$PACKAGE_DIR/." "$APP_DIR/"
printf '%s\n' "$VERSION" > "$APP_DIR/.xray-console-ui-release"
chmod 600 "$APP_DIR/.xray-console-ui-release"

sh "$APP_DIR/scripts/setup-panel.sh"
