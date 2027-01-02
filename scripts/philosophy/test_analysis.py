"""Regression checks for PHTI aggregates, using only synthetic answers."""
import itertools
import tempfile
import unittest
from pathlib import Path

from analyze import score, tables, unique_pairs, render, dimensions


class AnalysisTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.sample = score()

    def test_reference_cohort(self):
        report = tables(self.sample)
        self.assertEqual(len(report['items'][2]), 36)
        self.assertEqual(len(report['axes'][2]), 18)
        self.assertEqual(len(report['matrix'][2]), 90)
        self.assertEqual(sum(row[1] for row in report['types'][2]), 50)
        overview = dict(report['overview'][2])
        self.assertEqual(overview['暂不定型'], 17)
        self.assertEqual(overview['18 轴有效配对'], 606)
        self.assertEqual(overview['反向'], 7)
        for row in report['axes'][2]:
            self.assertEqual(row[3], sum(row[4:7]))

    def test_leave_one_out_matches_exhaustive_pairs(self):
        vectors = list(itertools.product([-2,0,1],repeat=4))
        expected = [0]*4
        for x,y in itertools.combinations(vectors,2):
            differences = [k for k in range(4) if x[k]*y[k]<0]
            if len(differences)==1:
                expected[differences[0]]+=1
        rows=[{'values':row} for row in vectors+[(None,1,-2,-2)]]
        self.assertEqual(unique_pairs(rows,4), (expected,len(vectors)))

    def test_direction_and_denominators(self):
        data={'keys':[{'name':'test','b':0,'a':1,'plus':'+','minus':'-'}],
              'rows':[{'values':pair} for pair in [(2,-1),(1,0),(-1,-2),(-1,2),(-2,1),(None,1)]]}
        axes,matrix=dimensions(data)
        self.assertEqual(axes[0][3:8],[5,1,1,3,'60.0%'])
        self.assertEqual(axes[0][9:12],[2,1,'50.0%'])
        self.assertEqual(axes[0][13:16],[3,2,'66.7%'])
        self.assertEqual(sum(sum(row[2:]) for row in matrix),5)

    def test_preview_exclusions_do_not_inflate_skips(self):
        form = dict(quiz=self.sample['quiz'], consent=True, answers=[2]*36, seconds=[None]*36,
                    edits=[0]*36, first=None, rating=None, highlight=None, unclear=[])
        missing = dict(form, answers=[None]+[2]*35)
        skipped = dict(missing, seconds=[0]*36)
        preview = dict(skipped, answers=[2]+[None]*35)
        report = score([form, missing, skipped, preview])
        self.assertEqual(report['excluded'], 2)
        self.assertEqual(len(report['rows']), 2)
        self.assertEqual(tables(report)['items'][2][0][3:5], [1, 1])

    def test_empty_and_private_output(self):
        with tempfile.TemporaryDirectory() as folder:
            path=Path(folder)
            render(path,{**self.sample,'rows':[]},'空白测试')
            self.assertIn('暂无符合条件',(path/'index.html').read_text())
            render(path,self.sample,'模拟样本')
            self.assertEqual(len(list(path.glob('*.csv'))),6)
            for item in path.iterdir():
                self.assertNotIn('submission_id',item.read_text())
                self.assertNotIn('"answers"',item.read_text())


if __name__=='__main__':
    unittest.main()
