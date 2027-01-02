"""Private PHTI pilot. Read via authenticated Wrangler, score locally, write aggregates only."""
import argparse
import csv
import html
import json
import math
import os
from pathlib import Path
import shutil
from statistics import median
import subprocess
import tempfile
from collections import Counter

ROOT = Path(__file__).resolve().parent
COLLECTOR = ROOT / 'collector'
NODE = shutil.which('node') or str(COLLECTOR / 'local-node')
VERSION = '0.2.0'


def query(sql):
    local = COLLECTOR / 'node_modules/wrangler/bin/wrangler.js'
    cmd = [NODE, str(local)] if local.exists() else ['wrangler']
    env = dict(os.environ, WRANGLER_SEND_METRICS='false', WRANGLER_HIDE_BANNER='true')
    # Keep Wrangler's diagnostic files out of the site and expire them on return.
    with tempfile.TemporaryDirectory() as logs:
        env['WRANGLER_LOG_PATH'] = logs
        res = subprocess.run(cmd + ['d1', 'execute', 'phti-responses', '--remote',
                                    '--json', '--command', sql], cwd=COLLECTOR, env=env,
                             text=True, stdout=subprocess.PIPE, check=True, timeout=120)
    result, = json.loads(res.stdout)
    if not result['success']:
        raise RuntimeError('D1 查询失败')
    return result['results']


def from_database():
    # Pin the upper bound. Page by integer key, without downloading submission IDs.
    end = query('SELECT coalesce(max(seq),0) AS last FROM responses')[0]['last']
    cursor = 0
    while cursor < end:
        rows = query(f'SELECT seq,payload FROM responses WHERE seq>{int(cursor)} '
                     f"AND seq<={int(end)} AND received_day>date('now','-90 days') "
                     'ORDER BY seq LIMIT 500')
        if not rows:
            break
        for row in rows:
            cursor = row['seq']
            yield json.loads(row['payload'])


def score(records=None):
    args = [NODE, str(ROOT / 'score.mjs')]
    if records is None:
        args.append('--sample')
    run = subprocess.run(args, input=json.dumps(records), text=True, stdout=subprocess.PIPE, check=True)
    data = json.loads(run.stdout)
    if data['quiz'] != VERSION:
        raise ValueError('题库与分析版本不一致')
    return data


def pct(n, total):
    return f'{n / total:.1%}' if total else '—'


def entropy(counts):
    total = sum(counts)
    if not total:
        return '—'
    return round(sum((c/total)*math.log(total/c) for c in counts if c)/math.log(len(counts)), 3)


def unique_pairs(rows, width):
    # Bitsets of respondents on either side. Count each pair once.
    # Only complete questionnaires enter this leave-one-item-out comparison.
    masks = [[0,0] for _ in range(width)]
    unique = [0]*width
    complete = 0
    for r in rows:
        if None in r['values']:
            continue
        once = multiple = 0
        opposites = []
        for v, sides in zip(r['values'], masks):
            other = sides[int(v < 0)] if v else 0
            if v:
                sides[int(v > 0)] |= 1 << complete
            opposites.append(other)
            multiple |= once & other
            once |= other
        for j, opposite in enumerate(opposites):
            unique[j] += bin(opposite & ~multiple).count("1")
        complete += 1
    return unique, complete


def questions(data):
    rows = data['rows']
    unique, complete = unique_pairs(rows, len(data['qs']))
    table = []
    for j,q in enumerate(data['qs']):
        values = [r['values'][j] for r in rows if r['answers'][j] is not None]
        plus, minus = sum(v>0 for v in values), sum(v<0 for v in values)
        counts = Counter(r['answers'][j] for r in rows)
        freq = [counts[x] for x in range(4 if q['id']==13 else 5)]
        times = [r['seconds'][j] for r in rows if r['seconds'][j] is not None]
        changes = sum(r['edits'][j]>0 for r in rows)
        unclear = sum(q['id'] in r['unclear'] for r in rows)
        n = len(values)
        table.append([q['id'],q['title'],q['key'],n,counts[None],pct(counts[None],len(rows)),
                      plus,values.count(0),minus,pct(plus*minus,n*(n-1)//2),entropy(freq),
                      unique[j] if complete>=2 else '—',median(times) if times else '—',
                      changes,unclear,*freq,*(['—'] if len(freq)==4 else [])])
    return table,complete


def dimensions(data):
    summary,matrices=[],[]
    for k in data['keys']:
        pairs = [(r['values'][k['b']],r['values'][k['a']]) for r in data['rows']]
        pairs = [(b,a) for b,a in pairs if b is not None and a is not None]
        n = len(pairs)
        pos = sum(b>0 for b,a in pairs)
        neg = sum(b<0 for b,a in pairs)
        pn = sum(b>0>a for b,a in pairs)
        np = sum(b<0<a for b,a in pairs)
        same = sum(b*a>0 for b,a in pairs)
        neutral = n-same-pn-np
        counts = Counter(pairs)
        # Question 13 has only two action scores, so keep its raw gap separate.
        gap = round(sum(abs(b-a) for b,a in pairs)/n,2) if n and k['a']!=12 else '—'
        summary.append([k['name'],k['b']+1,k['a']+1,n,same,neutral,pn+np,pct(pn+np,n),
                        k['plus'],pos,pn,pct(pn,pos),k['minus'],neg,np,pct(np,neg),gap])
        for b in range(2,-3,-1):
            matrices.append([k['name'],b,*[counts[b,a] if k['a']!=12 or abs(a)==1 else '—'
                                         for a in range(2,-3,-1)]])
    return summary,matrices

def tables(data):
    rows=data['rows']
    n=len(rows)
    items,complete=questions(data)
    axes,matrix=dimensions(data)
    ratings=Counter(r['rating'] for r in rows)
    votes=Counter(r['highlight'] for r in rows)
    first=Counter(r['first'] for r in rows)
    distribution=Counter(r['type'] for r in rows)
    ties=sum(' × ' in r['type'] for r in rows)
    names=data['types']+sorted(t for t in distribution if ' × ' in t)+['暂不定型']
    types=[]
    for name in names:
        entries=[r for r in rows if r['type']==name]
        feedback=[r['rating'] for r in entries if r['rating'] is not None]
        margin=[r['margin'] for r in entries if r['margin'] is not None]
        types.append([name,len(entries),pct(len(entries),n),median(margin) if margin else '—',
                      len(feedback),round(sum(feedback)/len(feedback),2) if feedback else '—'])
    total=sum(x[3] for x in axes)
    cross=sum(x[6] for x in axes)
    stats=[('纳入答卷',n),('36 题全答',complete),('暂不定型',distribution['暂不定型']),
           ('并列',ties),('18 轴有效配对',total),('反向',cross),('反向率',pct(cross,total))]
    if data.get('excluded'):
        stats.append(('旧版预览等未达提交条件的答卷（筛选首次前排除）',data['excluded']))
    feedback=[['首次作答',label,first[key]] for key,label in [(True,'是'),(False,'否'),(None,'未填')]]
    feedback.extend(['认同度',str(i) if i else '未填',ratings[i]] for i in [1,2,3,4,5,None])
    titles=['人格总结','信念反差','选择分析','追问','都没戳中','未填']
    feedback.extend(['最戳人',label,votes[key]] for label,key in zip(titles,data['highlights']+[None]))
    raw13=Counter(r['answers'][12] for r in rows)
    feedback.extend(['第 13 题',option,raw13[i]] for i,option in enumerate(data['qs'][12]['options']))
    return {
        'overview':('答卷概况',['指标','数值'],stats),
        'items':('36 道题 · 单题区分度',
            ['题','题目','轴','已答','跳过','跳过率','正向','中间','负向','分开率','信息熵','独有分开对数',
             '用时中位秒','改选人数','难选人数','选项 1','选项 2','选项 3','选项 4','选项 5'],items),
        'axes':('18 组信念和选择 · 反差方向',
            ['维度','信念题','行为题','双答','同向','含中间','反向','反向率','正向含义','信念正','正转负','正转负率',
             '负向含义','信念负','负转正','负转正率','平均绝对差'],axes),
        'types':('人格与报告评价',['类型','人数','占比','前两名分差中位数','评分人数','平均认同度'],types),
        'feedback':('试测反馈与旅费动机',['项目','选择','人数'],feedback),
        'matrix':('配对交叉表 · 每行是信念，每列是选择',
            ['维度','信念','选择 +2','选择 +1','选择 0','选择 −1','选择 −2'],matrix)
    }


def render(path,data,title):
    path.mkdir(parents=True,exist_ok=True,mode=0o700)
    info=tables(data)
    def cells(tag,values):
        return '<tr>'+''.join(f'<{tag}>{html.escape(str(x))}</{tag}>' for x in values)+'</tr>'
    content=[]
    for key,(heading,cols,rows) in info.items():
        with (path/(key+'.csv')).open('w',encoding='utf-8-sig',newline='') as f:
            writer=csv.writer(f)
            writer.writerow(cols)
            writer.writerows(rows)
        body=''.join(cells('td',row) for row in rows)
        content.append(f'<h2>{heading}</h2><div><table><thead>{cells("th",cols)}</thead><tbody>{body}</tbody></table></div>')
    markup="""<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>PHTI 试测</title>
<style>body{font:15px/1.65 system-ui,sans-serif;color:#221f20;background:#faf7ed;margin:4vw auto;padding:0 4vw;max-width:1320px}
h1{font-size:clamp(22px,3vw,36px)}h2{font-size:20px;margin-top:36px}b{background:#ffdc49;padding:5px 12px}
div{overflow:auto;max-height:68vh;border:2px solid;border-radius:12px}
table{border-collapse:collapse;background:#fff;width:100%;font-variant-numeric:tabular-nums;text-align:right}
th,td{padding:9px 13px;white-space:nowrap;border-bottom:1px solid #ddd}
th{position:sticky;top:0;background:#ffdc49}td:first-child,th:first-child{position:sticky;left:0;background:#fff4bc;text-align:left}
th:first-child{z-index:1;background:#ffdc49}tr:hover td{background:#ebe6ff}p{max-width:65em}</style>
<b>PHTI · 私有汇总</b>"""
    markup+=f'<h1>{title} · 题库 {VERSION}</h1>'
    if not data['rows']:
        markup+='<p>暂无符合条件的答卷。空白指标不代表零分。</p>'
    markup+='''<p>仅统计主动提交的答卷。分开率是本题已答者中投向相反的两人组合比例。独有分开只看全答卷中仅此一题方向相反的组合。信息熵按原始选项归一化。改选、用时与难选人数单列。</p>
<p>反向率以双答为分母，含中间项不算反向。正转负率以信念正向且双答为分母。选项 1 到 5 按甲、偏甲、相当、偏乙、乙排列，第 13 题按甲乙丙丁列示，选择仅计 ±1。破折号表示不适用或无数据。</p>'''
    (path/'index.html').write_text(markup+''.join(content)+'</html>',encoding='utf-8')


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    mode=parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--remote',action='store_true',help='通过已登录的 Wrangler 读取 D1')
    mode.add_argument('--sample',action='store_true',help='使用 50 份模拟答卷，不连接数据库')
    parser.add_argument('--first-only',action='store_true',help='只统计自报首次作答者')
    parser.add_argument('--out',type=Path,help='本机私有目录，默认 ~/PHTI-reports')
    opts=parser.parse_args()
    suffix='sample' if opts.sample else 'pilot'
    if opts.first_only:
        suffix+='-first'
    output=(opts.out or Path.home()/'PHTI-reports'/suffix).resolve()
    if output.is_relative_to(ROOT.parents[1]):
        parser.error('分析结果请保存到站点仓库之外。')
    if not shutil.which(NODE):
        parser.error('请安装 Node.js 24 或将 Node 可执行文件链接到 collector/local-node。')
    if opts.remote and not (COLLECTOR / 'wrangler.json').is_file():
        parser.error('找不到私有 Wrangler 配置，见脚本目录中的 PILOT.md。')
    os.umask(0o077)
    records=None
    if opts.remote:
        records=[p for p in from_database() if p.get('quiz')==VERSION and p.get('consent') is True]
    data=score(records)
    if opts.first_only:
        data['rows']=[r for r in data['rows'] if r['first'] is True]
    title='模拟角色 · 不含真人' if opts.sample else '自愿试测答卷'
    if opts.first_only:
        title+=' · 自报首次'
    render(output,data,title)
    print(title,len(data['rows']),'份',output/'index.html')


if __name__=='__main__':
    main()
