"""Replay the frozen editorial profiles. No fitting, randomness, or network."""
import csv
import itertools
import json
import sys
from pathlib import Path

root = Path(__file__).resolve().parent
raw = json.loads((root / 'baseline.json').read_text())
updates = {int(k): v for k, v in json.loads((root / 'second.json').read_text()).items()}
qs = json.loads((root.parents[1] / 'philosophy/questions.json').read_text())
sample, axes = raw['sample'], raw['axes']
target = {q['dim']: q['id'] for q in qs if q['id'] in updates}
assert sorted(updates) == [5,13,15,17,25,26,27,29]
assert len(qs)==36 and len(sample)==50 and len(axes)==18
for j,(q,(k,t,s)) in enumerate(zip(qs,raw['order']),1):
    a=axes[k]
    assert (q['id'],q['key'],q['dim'],q['sign'],q['side'])==(j,a['name'],k,s,'AB'[1-t])
    if j in updates:
        r=updates[j]['responses']
        assert t==1 and len(r)==50
        assert set(r)<=set('ABCD.' if j==13 else 'Pp0nN.')
        assert [p=='.' for p in r]==[p=='.' for p in a['sim'][1]]
    else:
        original=a['a' if t else 'b']
        assert q['text']==original[0] and q['options']==original[1:][::s]
score={'P':2,'p':1,'n':-1,'N':-2,'0':0,'.':None,'A':1,'B':1,'C':-1,'D':-1}

def values(changed,full):
    rows=[]
    for i,p in enumerate(sample):
        row=[]
        for k,a in enumerate(axes):
            b,action=a['sim'][:2]
            if target.get(k) in changed:
                action=updates[target[k]]['responses']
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

def choice(i,q,new):
    n=q['id']
    ch=(updates[n]['responses'] if new and n in updates else axes[q['dim']]['sim'][int(q['side']=='A')])[i]
    if ch=='.':return '跳过'
    if new and n==13:return q['options']['ABCD'.index(ch)]
    return ['明确乙','偏乙','中间','偏甲','明确甲'][2+score[ch]*q['sign']]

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

if __name__=='__main__':
    main(Path(sys.argv[1]) if len(sys.argv)>1 else Path('trial-output'))
