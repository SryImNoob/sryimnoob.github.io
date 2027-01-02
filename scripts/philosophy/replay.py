"""Replay the frozen editorial profiles. No fitting, randomness, or network."""
import csv
import itertools
import json
import sys
from pathlib import Path

root = Path(__file__).resolve().parent
raw = json.loads((root / 'baseline.json').read_text())
updates = {int(k): v for k, v in json.loads((root / 'second.json').read_text()).items()}
trial = {int(k): v for k, v in json.loads((root / 'third.json').read_text()).items()}
assert sorted(trial)==[3,26]
qs = json.loads((root.parents[1] / 'philosophy/questions.json').read_text())
sample, axes = raw['sample'], raw['axes']
target = {q['dim']: q['id'] for q in qs if q['id'] in updates}
assert sorted(updates) == [5,13,15,17,25,26,27,29]
assert len(qs)==36 and len(sample)==50 and len(axes)==18
for j,(q,(k,t,s)) in enumerate(zip(qs,raw['order']),1):
    a=axes[k]
    assert (q['id'],q['key'],q['dim'],q['sign'],q['side'])==(j,a['name'],k,s,'AB'[1-t])
    if j in trial:
        entry=trial[j]
        before=updates[j]['responses'] if j in updates else a['sim'][1]
        after=entry['responses']
        assert t==1 and len(after)==50 and set(after)<=set('Pp0nN.')
        assert [x=='.' for x in before]==[x=='.' for x in after]
        assert set(entry['changes'])=={p['name'] for i,p in enumerate(sample) if before[i]!=after[i]}
        assert entry['current']=={key:q[key] for key in ('title','text','options')}
        q={**q,**entry['previous']}
    if j in updates:
        r=updates[j]['responses']
        assert t==1 and len(r)==50
        assert set(r)<=set('ABCD.' if j==13 else 'Pp0nN.')
        assert [p=='.' for p in r]==[p=='.' for p in a['sim'][1]]
    else:
        original=a['a' if t else 'b']
        assert q['text']==original[0] and q['options']==original[1:][::s]
score={'P':2,'p':1,'n':-1,'N':-2,'0':0,'.':None,'A':1,'B':1,'C':-1,'D':-1}

def values(changed,full,third=()):
    overrides={qs[qid-1]['dim']:trial[qid]['responses'] for qid in third}
    rows=[]
    for i,p in enumerate(sample):
        row=[]
        for k,a in enumerate(axes):
            b,action=a['sim'][:2]
            if target.get(k) in changed:
                action=updates[target[k]]['responses']
            action=overrides.get(k,action)
            row.append((score[b[i]],score[action[i]]) if full or a['key'] in p['notes'] else (None,None))
        rows.append(row)
    return rows

def diff(rows):
    v=[b*a for row in rows for b,a in row if None not in (b,a)]
    return [len(v),sum(x>0 for x in v),v.count(0),sum(x<0 for x in v)]

def pairs(rows,limit=3,baseline=None):
    out={}
    for i,j in itertools.combinations(range(len(rows)),2):
        use=[k for k,(l,r) in enumerate(zip(rows[i],rows[j])) if None not in l+r]
        if baseline is not None:
            use=[k for k in use if 0 not in rows[i][k]+rows[j][k]+baseline[i][k]+baseline[j][k]]
        if len(use)>=limit:
            b,a=({k for k in use if rows[i][k][t]*rows[j][k][t]<0} for t in [0,1])
            out[i,j]=[len(b),len(a),len(b|a)]
    return out

def report(p):
    return [len(p),*[sum(v[t]>0 for v in p.values()) for t in range(3)],sum(v[2]>1 for v in p.values())]

def choice(i,q,new,third=()):
    n=q['id']
    ch=(updates[n]['responses'] if new and n in updates else axes[q['dim']]['sim'][int(q['side']=='A')])[i]
    if n in third:ch=trial[n]['responses'][i]
    if ch=='.':return '跳过'
    if new and n==13:return q['options']['ABCD'.index(ch)]
    return ['明确乙','偏乙','中间','偏甲','明确甲'][2+score[ch]*q['sign']]

def third_round(export):
    # Same people, masks, eligibility and decision rules for all four arms.
    total, axes_out, switches, people, sensitivity = [], [], [], [], []
    previous = set(updates)
    both = set(trial)
    for full,label in [(False,'限原标注'),(True,'含外推')]:
        old = values(previous,full)
        new = values(previous,full,both)
        reference = pairs(old)
        for version,ids in [('上轮',set()),('只改03',{3}),('只改26',{26}),('两题都改',both)]:
            rows = values(previous,full,ids)
            comparison = pairs(rows)
            assert comparison.keys() == reference.keys()
            if not full:
                expected = {'上轮':(389,433,248), '只改03':(390,430,247),
                            '只改26':(400,433,247), '两题都改':(401,430,246)}
                assert report(comparison)==[586,407,*expected[version]]
            total.append([label,version,*report(comparison),*diff(rows)])
            for (i,j),v in comparison.items():
                before = reference[i,j]
                if (bool(before[1]),bool(before[2])) != (bool(v[1]),bool(v[2])):
                    switches.append([label,version,sample[i]['name'],sample[j]['name'],*before[1:],*v[1:]])
            print(label,version,report(comparison),diff(rows))
        for n in trial:
            k = qs[n-1]['dim']
            for version,rows in [('上轮',old),('本轮',new)]:
                ans = [row[k][1] for row in rows if row[k][1] is not None]
                axes_out.append([label,n,version,sum(x>0 for x in ans),ans.count(0),
                                 sum(x<0 for x in ans),
                                 sum(row[k][1] is None for row in rows),
                                 *diff([[row[k]] for row in rows])])
            # Leave each changed judgment out in turn, including neutral answers.
            for i,person in enumerate(sample):
                if old[i][k] == new[i][k]:
                    continue
                alternate = [row.copy() for row in new]
                alternate[i][k] = old[i][k]
                sensitivity.append([label,n,person['name'],*report(pairs(alternate)),*diff(alternate)])
        for minimum,mode in [(5,'五维以上'),(3,'两版同去中间项')]:
            p0 = pairs(old,minimum,new if minimum==3 else None)
            p1 = pairs(new,minimum,old if minimum==3 else None)
            assert p0.keys()==p1.keys()
            for title,p in [('上轮',p0),('本轮',p1)]:
                total.append([label+' · '+mode,title,*report(p),*['']*4])

    for i,person in enumerate(sample):
        for n,entry in trial.items():
            q = qs[n-1]
            a = axes[q['dim']]
            belief = next(b for b in qs if b['key']==q['key'] and b['side']=='B')
            people.append([person['name'],n,int(a['key'] in person['notes']),choice(i,belief,True),
                           choice(i,q,True),choice(i,q,True,both),entry['changes'].get(person['name'],'')])
    pair_names = ['可比','信念分开','行为分开','合并分开','多维分开']
    status_names = ['双答','同向','含中间','反向']
    export('round3-overview',['样本','方案',*pair_names,*status_names],total)
    export('round3-axes',['样本','题','版本','行为正','行为中','行为负','跳过或未纳入',*status_names],axes_out)
    export('round3-roles',['人物','题','原有标注','信念','上轮行为','本轮行为','改选假设'],people)
    export('round3-pairs',['样本','方案','甲','乙','旧行为分歧维数','旧合并分歧维数','新行为分歧维数','新合并分歧维数'],switches)
    export('round3-sensitivity',['样本','还原题','还原角色',*pair_names,*status_names],sensitivity)
    export('answers-v3',['角色']+[str(q['id'])+' '+q['key']+q['side'] for q in qs],
           ([p['name']]+[choice(i,q,True,both) for q in qs] for i,p in enumerate(sample)))


def main(dest):
    dest.mkdir(exist_ok=True,parents=True)
    def export(name,h,data):
        with (dest/(name+'.csv')).open('w',encoding='utf-8-sig',newline='') as f:
            w=csv.writer(f)
            w.writerow(h)
            w.writerows(data)
    total,detail,changes=[],[],[]
    for full,label in [(False,'限原标注'),(True,'含外推')]:
        old=values(set(),full)
        new=values(set(updates),full)
        for mode,minimum,mask in [('全部',3,None),('五维以上',5,None),('两版同去中间项',3,old)]:
            p=pairs(old,minimum,new if mask else None)
            r=pairs(new,minimum,mask)
            assert p.keys()==r.keys()
            for version,x in [('原版',p),('新版',r)]:
                total.append([label,mode,version]+report(x))
            if mode=='全部':
                if not full: assert report(p)==[586,407,422,463,288] and diff(old)==[330,269,51,10]
                print(label,report(p),'->',report(r),diff(old),'->',diff(new))
                for i,j in p:
                    changes.append([label,sample[i]['name'],sample[j]['name'],*p[i,j],*r[i,j]])
        for k,n in sorted(target.items(), key=lambda x:x[1]):
            only=values({n},full)
            revert=values(set(updates)-{n},full)
            def describe(rows):
                both=[[row[k]] for row in rows]
                ans=[row[k][1] for row in rows if row[k][1] is not None]
                return [*diff(both),sum(a>0 for a in ans),ans.count(0),sum(a<0 for a in ans)]
            detail.append([label,n,axes[k]['name'],*describe(old),*describe(new),
                report(pairs(only))[3],report(pairs(revert))[3],updates[n]['reason']])
    export('overview',['样本','门槛','版本','可比','信念分开','行为分开','合并分开','多维分开'],total)
    export('pairs',['样本','甲','乙','旧信念','旧行为','旧合并','新信念','新行为','新合并'],changes)
    export('axes',['样本','题','轴']+[v+w for v in ['旧','新'] for w in ['双答','同向','含中间','异向','行为正','行为中','行为负']]+['只改此题合并分开','只撤此题合并分开','假设'],detail)
    for new in [False,True]:
        export('answers-v'+str(1+int(new)),['角色']+[str(q['id'])+' '+q['key']+q['side'] for q in qs],
               ([p['name']]+[choice(i,q,new) for q in qs] for i,p in enumerate(sample)))
    export('diff',['人物','题目','原有标注','原版','新版','假设'],
           ([p['name'],q['id'],int(axes[q['dim']]['key'] in p['notes']),choice(i,q,False),choice(i,q,True),updates[q['id']]['reason']]
            for i,p in enumerate(sample) for q in qs if q['id'] in updates and choice(i,q,False)!=choice(i,q,True)))

    third_round(export)

if __name__=='__main__':
    main(Path(sys.argv[1]) if len(sys.argv)>1 else Path('trial-output'))
