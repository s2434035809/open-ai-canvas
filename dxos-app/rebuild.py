#!/usr/bin/env python3
"""Build a DX OS frontend from an isolated export of a local git ref."""
import argparse
import hashlib
import json
import os
import platform
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
AGENT_LOCK_MARKER = '.dxos-lock-sha256'
# TypeScript 7 的并行检查器会按 CPU 数启动多个 checker；单线程模式降低构建内存峰值。
BUILD_SCRIPT_RE = re.compile(r'"build"\s*:\s*"([^"]*)"')


def find_bun():
    candidates = [
        shutil.which('bun'),
        Path.home() / '.npm-global' / 'bin' / 'bun',
        Path.home() / '.bun' / 'bin' / 'bun',
        Path.home() / '.local' / 'bin' / 'bun',
        '/opt/homebrew/bin/bun',
        '/usr/local/bin/bun',
    ]
    for candidate in candidates:
        if candidate and Path(candidate).is_file():
            return str(candidate)
    return None


def install_dependencies(stage, bun):
    print('按 web/bun.lock 在本机安装前端依赖（不需要 Docker）…')
    subprocess.run([bun, 'install', '--frozen-lockfile'], cwd=stage / 'web', check=True)


def bound_typecheck_memory(stage):
    """把 tsc 的并行检查器限制为单线程，避免在低内存 Docker 虚拟机里被 OOM 杀死。"""
    package = stage / 'web' / 'package.json'
    source = package.read_text()
    match = BUILD_SCRIPT_RE.search(source)
    if not match or 'tsc --noEmit' not in match.group(1) or '--singleThreaded' in match.group(1):
        return
    command = match.group(1).replace('tsc --noEmit', 'tsc --noEmit --singleThreaded', 1)
    package.write_text(source[:match.start(1)] + command + source[match.end(1):])
    print(f'类型检查改为单线程（避免 OOM）：{command}')


def bound_vite_chunk_count(stage):
    """合并 @lobehub/icons 与 shiki/mermaid 的零散动态分片，避免包内文件数突破 DX OS 2048 上限。"""
    vite_config = stage / 'web/vite.config.ts'
    if not vite_config.is_file():
        return
    source = vite_config.read_text()
    if 'vendor-lobe-icons' in source:
        return
    needle = 'groups: ['
    if source.count(needle) != 1:
        return
    extra_groups = """groups: [
                        {
                            name: "vendor-lobe-icons",
                            minSize: 0,
                            test: /node_modules[\\\\/]@lobehub[\\\\/]icons[\\\\/]/,
                            priority: 25,
                        },
                        {
                            name: "vendor-shiki",
                            minSize: 0,
                            test: /node_modules[\\\\/](?:@shikijs|shiki)[\\\\/]/,
                            priority: 16,
                        },
                        {
                            name: "vendor-mermaid",
                            minSize: 0,
                            test: /node_modules[\\\\/](?:mermaid|@mermaid-js|langium|chevrotain)[\\\\/]/,
                            priority: 15,
                        },"""
    vite_config.write_text(source.replace(needle, extra_groups, 1))



def build_frontend(stage, commit, bun):
    env = os.environ.copy()
    env['CANVAS_BUILD_COMMIT'] = commit
    command = [bun, 'run', 'build']
    result = subprocess.run(command, cwd=stage / 'web', env=env)
    if result.returncode in (137, -9):
        raise SystemExit('前端构建被系统终止：可用内存不足，请关闭占用内存的程序后重试。')
    if result.returncode:
        raise subprocess.CalledProcessError(result.returncode, command)


def find_npm():
    candidates = [
        shutil.which('npm'),
        Path.home() / '.local' / 'bin' / 'npm',
        '/opt/homebrew/bin/npm',
        '/usr/local/bin/npm',
        '/usr/bin/npm',
    ]
    for candidate in candidates:
        if candidate and Path(candidate).is_file():
            return str(candidate)
    raise RuntimeError('找不到 npm，无法安装 Agent 运行时依赖')


def npm_platform_target():
    machine = platform.machine().lower()
    cpu = {
        'x86_64': 'x64',
        'amd64': 'x64',
        'aarch64': 'arm64',
    }.get(machine, machine)
    return sys.platform, cpu


def matches_platform_constraint(value, current):
    values = value if isinstance(value, list) else [value]
    normalized = {str(item) for item in values if item}
    allowed = {item for item in normalized if not item.startswith('!')}
    denied = {item[1:] for item in normalized if item.startswith('!') and len(item) > 1}
    return current not in denied and (not allowed or current in allowed or 'any' in allowed)


def prune_incompatible_platform_packages(modules):
    """移除 npm 错装到其它 OS/CPU 的可选包。

    npm 11.9 在这种嵌套 optionalDependencies 布局下会安装全部 26 个 esbuild
    平台包，使 Agent 运行时从约 241 MB 膨胀到 515 MB，DXOS 包随即超过 200 MB。
    这些包在当前宿主机上不可执行，安装后按 package.json 的 os/cpu 约束清掉即可。
    """
    current_os, current_cpu = npm_platform_target()
    package_roots = []
    for package_json in modules.rglob('package.json'):
        package_dir = package_json.parent
        is_package_root = (
            package_dir.parent.name == 'node_modules'
            or (package_dir.parent.name.startswith('@') and package_dir.parent.parent.name == 'node_modules')
        )
        if is_package_root:
            package_roots.append(package_json)

    removed = []
    for package_json in sorted(package_roots, key=lambda path: len(path.parts)):
        package_dir = package_json.parent
        if not package_dir.exists():
            continue
        try:
            metadata = json.loads(package_json.read_text(encoding='utf-8'))
        except (OSError, ValueError):
            continue
        os_ok = matches_platform_constraint(metadata['os'], current_os) if metadata.get('os') else True
        cpu_ok = matches_platform_constraint(metadata['cpu'], current_cpu) if metadata.get('cpu') else True
        if os_ok and cpu_ok:
            continue
        shutil.rmtree(package_dir)
        removed.append(package_dir.relative_to(modules).as_posix())
    return removed


def ensure_agent_runtime_deps(stage):
    runtime = stage / 'backend' / 'agent-runtime' / 'pi'
    lock = runtime / 'package-lock.json'
    if not lock.is_file():
        return
    expected = hashlib.sha256(lock.read_bytes()).hexdigest()
    modules = runtime / 'node_modules'
    marker = modules / AGENT_LOCK_MARKER
    if marker.is_file() and marker.read_text(encoding='utf-8').strip() == expected:
        return
    print('按目标提交的 package-lock.json 安装 Agent 运行时依赖…')
    npm = find_npm()
    subprocess.run(
        [npm, 'ci', '--omit=dev', '--no-audit', '--no-fund'],
        cwd=runtime,
        check=True,
    )
    removed = prune_incompatible_platform_packages(modules)
    if removed:
        print(f'已清理 {len(removed)} 个不属于当前平台的可选依赖')
    marker.write_text(expected + '\n', encoding='utf-8')


def replace_once(path, old, new):
    source = path.read_text()
    if source.count(old) != 1:
        raise RuntimeError(f'上游代码已变化，请重新检查 DX OS 适配位置：{path.name}')
    path.write_text(source.replace(old, new))

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--ref', default='HEAD',
                        help='要打包的 git 引用，默认当前检出（HEAD）')
    parser.add_argument('--backend', choices=('bundled', 'external'), default='bundled',
                        help='bundled：同时打入后端二进制；external：只打包前端')
    parser.add_argument('--backend-bin', default=None,
                        help='bundled 模式使用的后端二进制；必须是 build-backend.py 按 --commit 新编译的产物（含 .build.json 指纹）')
    parser.add_argument('--no-package', action='store_true',
                        help='只构建前端 dist，不调用 build.py 打包')
    parser.add_argument('--source-root', default=None,
                        help='从该目录取源码（通常是 git archive 导出的目标提交）；默认当前仓库')
    parser.add_argument('--commit', default=None,
                        help='目标提交号；git archive 导出的源码不含 .git，必须用它标注来源')
    parser.add_argument('--package-script', default=None,
                        help='打包脚本路径；配合 --source-root 使用当前仓库里最新的 dxos-app/build.py')
    parser.add_argument('--refresh-deps', action='store_true',
                        help='强制按当前 web/bun.lock 重新安装前端依赖')
    parser.add_argument('--lineage', choices=('auto', 'main', 'dev'), default='auto',
                        help='安装包源码线，透传给 build.py；auto 按后端迁移计划识别')
    args = parser.parse_args()
    builds = REPO / '.local/dxos-builds'
    builds.mkdir(parents=True, exist_ok=True)
    if args.source_root:
        # 目标源码已由调用方导出（更新器用 git archive），这里只负责构建与打包。
        stage = Path(args.source_root).resolve()
        if not (stage / 'web' / 'bun.lock').is_file():
            raise SystemExit(f'--source-root 不是完整的仓库导出：{stage}')
        if (stage / '.git').exists():
            actual = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=stage, text=True).strip()
            if args.commit and args.commit != actual:
                raise SystemExit(f'--commit {args.commit} 与源码目录 HEAD {actual} 不一致')
            commit = actual
        elif args.commit:
            commit = args.commit.strip()
            if args.ref != 'HEAD':
                resolved = subprocess.check_output(['git', 'rev-parse', args.ref], cwd=REPO, text=True).strip()
                if resolved != commit:
                    raise SystemExit(f'--ref {args.ref} 解析出 {resolved}，与 --commit {commit} 不一致')
        else:
            # 导出目录没有 .git，之前回落到仓库 HEAD：构建的是目标提交，元数据却记成当前检出，
            # 打包侧再拿它和后端比对就会误判为一致。
            raise SystemExit('--source-root 不含 .git，必须用 --commit 指定这棵树对应的提交号')
    else:
        commit = subprocess.check_output(['git', 'rev-parse', args.ref], cwd=REPO, text=True).strip()
        if args.commit and args.commit != commit:
            raise SystemExit(f'--commit {args.commit} 与 --ref {args.ref} 解析出的 {commit} 不一致')
        stage = Path(tempfile.mkdtemp(prefix=commit[:8] + '-', dir=builds))
        archive = stage / 'source.tar'
        subprocess.run(['git', 'archive', '--format=tar', '-o', str(archive), commit], cwd=REPO, check=True)
        with tarfile.open(archive) as bundle:
            bundle.extractall(stage)
        archive.unlink()
    if args.backend == 'bundled':
        ensure_agent_runtime_deps(stage)
    router = stage / 'web/src/router.tsx'
    content = router.read_text()
    if content.count('createBrowserRouter') != 2:
        raise RuntimeError('无法识别上游路由工厂，停止构建')
    router.write_text(content.replace('createBrowserRouter', 'createHashRouter'))
    replace_once(stage / 'web/src/services/api/request.ts',
                 'axios.create({ baseURL: apiBaseURL, withCredentials: true })',
                 'axios.create({ baseURL: apiBaseURL, withCredentials: false, withXSRFToken: false, xsrfCookieName: "" })')
    vite_config = stage / 'web/vite.config.ts'
    vite_source = vite_config.read_text()
    if 'base: "./"' not in vite_source:
        replace_once(vite_config, 'export default defineConfig({',
                     'export default defineConfig({\n    base: "./",')
    bound_vite_chunk_count(stage)
    bound_typecheck_memory(stage)
    bun = find_bun()
    if not bun:
        raise SystemExit('找不到 Bun：在线更新需要本机 Bun 1.x，请先安装 Bun 后重试（不再依赖 Docker）。')
    if args.refresh_deps or not (stage / 'web' / 'node_modules').is_dir():
        install_dependencies(stage, bun)
    metadata = {'commit': commit, 'ref': commit if args.source_root else args.ref,
                'version': (stage / 'VERSION').read_text().strip(),
                'adaptations': ['hash-router', 'host-cookie-auth', 'relative-assets',
                                'opaque-frame-locks', 'single-threaded-typecheck']}
    build_frontend(stage, commit, bun)
    (stage / 'web/dist/dxos-build-source.json').write_text(json.dumps(metadata, indent=2) + '\n')
    if not args.no_package:
        package_script = Path(args.package_script) if args.package_script else REPO / 'dxos-app/build.py'
        command = ['python3', str(package_script), '--dist', str(stage / 'web/dist'),
                   '--channel', 'auto', '--backend', args.backend,
                   '--repo-dir', str(stage), '--lineage', args.lineage]
        if args.backend_bin:
            command += ['--backend-bin', args.backend_bin]
        subprocess.run(command, check=True)
    print('Isolated source:', stage)

if __name__ == '__main__':
    main()
