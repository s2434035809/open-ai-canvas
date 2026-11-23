import importlib.util
from pathlib import Path
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('dxos_build', Path(__file__).with_name('build.py'))
build = importlib.util.module_from_spec(spec)
spec.loader.exec_module(build)


class SourceLineageTest(unittest.TestCase):
    def test_source_lineage_cannot_be_relabelled(self):
        original = build.SOURCE_ROOT
        self.addCleanup(setattr, build, 'SOURCE_ROOT', original)
        with tempfile.TemporaryDirectory() as directory:
            build.SOURCE_ROOT = Path(directory)
            migrations = build.SOURCE_ROOT / 'backend/internal/database/migrations.go'
            migrations.parent.mkdir(parents=True)
            for lineage, name in [('main', 'user_feedbacks'), ('dev', 'design_documents')]:
                with self.subTest(lineage=lineage):
                    migrations.write_text('version: 60, name: "' + name + '"')
                    self.assertEqual(build.resolve_source_lineage('auto'), lineage)
                    self.assertEqual(build.resolve_source_lineage(lineage), lineage)
                    with self.assertRaises(SystemExit):
                        build.resolve_source_lineage('dev' if lineage == 'main' else 'main')
            migrations.write_text('version: 60, name: "unknown"')
            with self.assertRaises(SystemExit):
                build.resolve_source_lineage('main')
            migrations.unlink()
            with self.assertRaises(SystemExit):
                build.resolve_source_lineage('main')


if __name__ == '__main__':
    unittest.main()
