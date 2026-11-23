import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('dxos_rebuild', Path(__file__).with_name('rebuild.py'))
rebuild = importlib.util.module_from_spec(spec)
spec.loader.exec_module(rebuild)


class BoundTypecheckMemoryTest(unittest.TestCase):
    def stage_with_build(self, build):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        web = Path(directory.name) / 'web'
        web.mkdir()
        (web / 'package.json').write_text(json.dumps({
            'scripts': {'build': build, 'typecheck': 'tsc --noEmit'},
        }))
        return Path(directory.name)

    def build_script(self, stage):
        return json.loads((stage / 'web/package.json').read_text())['scripts']['build']

    def test_serializes_typescript_check(self):
        stage = self.stage_with_build('tsc --noEmit && vite build')
        rebuild.bound_typecheck_memory(stage)
        self.assertEqual(self.build_script(stage), 'tsc --noEmit --singleThreaded && vite build')

    def test_is_idempotent(self):
        stage = self.stage_with_build('tsc --noEmit && vite build')
        rebuild.bound_typecheck_memory(stage)
        rebuild.bound_typecheck_memory(stage)
        self.assertEqual(self.build_script(stage), 'tsc --noEmit --singleThreaded && vite build')

    def test_leaves_build_without_typecheck_alone(self):
        stage = self.stage_with_build('vite build')
        rebuild.bound_typecheck_memory(stage)
        self.assertEqual(self.build_script(stage), 'vite build')

    def test_frontend_build_uses_host_bun_without_docker(self):
        with tempfile.TemporaryDirectory() as directory:
            stage = Path(directory)
            (stage / 'web').mkdir()
            (stage / 'web/package.json').write_text('{}')
            calls = []

            def run(command, **kwargs):
                calls.append((command, kwargs))
                return type('Result', (), {'returncode': 0})()

            original_run = rebuild.subprocess.run
            rebuild.subprocess.run = run
            self.addCleanup(setattr, rebuild.subprocess, 'run', original_run)
            rebuild.build_frontend(stage, 'abc123', '/opt/bun')

        self.assertEqual(calls[0][0], ['/opt/bun', 'run', 'build'])
        self.assertEqual(calls[0][1]['cwd'], stage / 'web')
        self.assertEqual(calls[0][1]['env']['CANVAS_BUILD_COMMIT'], 'abc123')

    def test_install_dependencies_uses_host_bun_without_docker(self):
        with tempfile.TemporaryDirectory() as directory:
            stage = Path(directory)
            (stage / 'web').mkdir()
            calls = []

            def run(command, **kwargs):
                calls.append((command, kwargs))
                return type('Result', (), {'returncode': 0})()

            original_run = rebuild.subprocess.run
            rebuild.subprocess.run = run
            self.addCleanup(setattr, rebuild.subprocess, 'run', original_run)
            rebuild.install_dependencies(stage, '/opt/bun')

        self.assertEqual(calls[0][0], ['/opt/bun', 'install', '--frozen-lockfile'])
        self.assertEqual(calls[0][1]['cwd'], stage / 'web')


if __name__ == '__main__':
    unittest.main()
