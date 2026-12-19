"""Project reviewed paper versions into shared clinical tables. No inferred endpoints."""
from pathlib import Path
import json
from innovative.model import source

CONFIG = Path(__file__).resolve().parents[2] / 'config'


def add_readouts(db):
    rows = {k: {r['id']: r for r in v} for k, v in db.items()}

    def add(table, key, **fields):
        # A scheduled rebuild may already contain the reviewed ID.
        old = rows[table].get(key)
        if old is not None:
            for k in ('hr', 'value', 'ci_low', 'ci_high', 'cutoff', 'observations'):
                if k in fields and fields[k] != old.get(k):
                    raise ValueError(f'Review conflicting {table} value {key} / {k}')
            return
        record = dict(id=key, **fields)
        rows[table][key] = record
        db[table].append(record)

    def cite(url, title, locator):
        s = source(url, title, locator=locator)
        key = s.pop('id')
        add('sources', key, **s)
        return key

    december = json.loads((CONFIG/'december-readouts.json').read_text())
    for table, batch in december.items():
        for record in batch:
            add(table, record['id'], **{k:v for k,v in record.items() if k!='id'})

    for nct, indication, disease, name, regimen, ns, publication, endpoints in (
        ('NCT04982237', 'cervical-cancer', '宫颈癌', 'COMPASSION-16', '含铂化疗 ± 贝伐珠单抗',
         [222, 223], 'https://doi.org/10.1016/S0140-6736(24)02135-4',
         [('PFS', '2023-09-04', 17.9, 'BICR', 'primary'), ('OS', '2024-04-30', 25.6, None, 'interim')]),
        ('NCT05008783', 'gastric-gej', '胃癌 / 胃食管交界部腺癌', 'COMPASSION-15', 'XELOX 化疗',
         [305, 305], 'https://www.nature.com/articles/s41591-024-03450-4',
         [('OS', '2023-08-18', 18.7, None, 'interim')]),
    ):
        card = json.loads((CONFIG/'clinical66'/f'{nct}.json').read_text())
        paper = card['paper']
        assert sum(ns) == card['N']['count']
        source_id = cite(publication, name, paper['locator'])
        register = cite(card['url'], card['study'], 'ClinicalTrials.gov · ' + card['version'])
        cervical = indication == 'cervical-cancer'
        add('indications', indication, name=disease, topic='oncology', disease_id=indication)
        setting = indication + '-1l'
        add('treatment_settings', setting, name=paper['scope'].split(' · ')[0], indication_id=indication,
            stage='持续、复发或转移性' if cervical else '局部晚期不可切除或转移性',
            histology=None if cervical else '腺癌', line='1L', drivers=None, biomarker=None if cervical else 'HER2 阴性',
            prior_therapy='一线', family=indication, cohort=None)
        add('trials', nct, registry_ids=[nct], title=card['study'], protocol=card['protocol'], short_name=name,
            oncology_name=name, molecule_ids=[card['m']], indication_ids=[indication], conditions=[disease],
            phases=card['phases'], countries=['China'], sponsor='Akeso', status=card['status'], topic='oncology',
            first_posted=None, start=None, updated=card['version'], version=card['sha256'], source_id=register,
            registry_enrollment=sum(ns), enrollment_type='ACTUAL', allocation='RANDOMIZED', design='随机双盲 III 期')
        comp = nct + '/main'
        for j, role in enumerate(['experimental', 'control']):
            arm = comp + '/' + role
            rx = setting + ('-pbo' if j else '-ak104')
            add('regimens', rx, name=('安慰剂' if j else '卡度尼利单抗') + ' + ' + regimen)
            add('regimen_components', rx+'/1', regimen_id=rx, molecule_id=None if j else card['m'],
                material='安慰剂' if j else None, stage='treatment', choice=None, dose=None if j else '10 mg/kg', schedule='Q3W')
            add('regimen_components', rx+'/2', regimen_id=rx, molecule_id=None, material=regimen, stage='treatment', choice=None)
            add('trial_arms', arm, trial_id=nct, regimen_id=rx, molecule_id=None if j else card['m'],
                dose='安慰剂 Q3W' if j else '10 mg/kg Q3W', n=ns[j], role='comparator' if j else 'experimental',
                topic='oncology', route='injection')
        add('trial_comparisons', comp, trial_id=nct, experimental_arm_id=comp+'/experimental', control_arm_id=comp+'/control',
            source_id=source_id, setting_id=setting, mechanism='pd1-ctla4', displacement='io_addition', region='中国',
            randomized=True, ratio='1:1', control_class='安慰剂 + '+regimen, design='双盲 III 期')
        for i, (metric, cutoff, followup, assessment, stage) in enumerate(endpoints):
            result = paper['results'][i]
            assert metric in result['endpoint'] and result['P']
            active, control = result['months']
            add('survival_analyses', comp+'/'+metric+'/'+cutoff, comparison_id=comp, endpoint=metric,
                source_id=source_id, cutoff=cutoff, hr=result['HR'], ci_low=result['CI95'][0], ci_high=result['CI95'][1],
                median_exp=None if active=='NR' else active, median_ctl=control,
                median_exp_status='NR' if active=='NR' else 'reported', median_ctl_status='reported',
                result_status='met', formal_test=True, analysis_stage=stage, assessment=assessment,
                p_value=result['P'], alpha_boundary=None, p_sidedness=None if cervical else 'one-sided',
                followup_months=followup, population='FAS' if cervical else 'ITT', analysis_n=sum(ns),
                window=f'中位随访 {followup} 个月', origin='published',
                event_count=None, hierarchy=result['endpoint'], note=paper['scope']+' · '+result['endpoint'],
                subgroup_id=None, chart_default=True, locator=paper['locator'], version=name+' · '+cutoff,
                supplementary_url='https://www.onclive.com/view/cadonilimab-plus-chemotherapy-provides-frontline-survival-benefit-in-metastatic-cervical-cancer' if cervical else 'https://akesobio.com/media/2169/aacr2024_ak104-302_final.pdf#page=5')

    trial = 'NCT05399888'
    slides = cite('https://investors.biogen.com/static-files/e68b8af3-5678-4479-afa7-9f5113672e20#page=9',
                  'Biogen · AAIC 2026 CELIA', 'pp.7, 9, 11 · disposition, MCP-Mod, CDR-SB')
    release = cite('https://biogen.gcs-web.com/news-releases/news-release-details/biogen-presents-phase-2-celia-data-aaic-demonstrating-meaningful',
                   'Biogen · CELIA 18-month clinical data', '60 mg Q24W · CDR-SB difference')
    extension = cite('https://investors.biogen.com/node/31166', 'Biogen · CELIA open-label extension', 'Two-year analyses')
    arms = [trial+'/60-q24w', trial+'/placebo']
    cid = trial+'/low-w76'
    pop = '早期 AD · FAS · 60 mg Q24W 对安慰剂'
    for j, (arm, dose, n, value, visit_n) in enumerate(zip(arms, ['60 mg Q24W', '安慰剂 Q12W'], [60,115], [1.5,2.1], [55,100])):
        add('trial_arms', arm, trial_id=trial, role='placebo' if j else 'active', molecule_id=None if j else 'diranersen',
            n=n, dose=dose, route='intrathecal', topic='alzheimers')
        add('trial_results', cid+'/cdr-sb/'+('placebo' if j else 'active'), arm_id=arm, metric='cdr-sb',
            value=value, unit='分', group=pop, analysis_n=visit_n, origin='published', topic='alzheimers',
            week=76, cutoff='2026-03-11', source_id=slides, locator='p.9 · adjusted mean change, rounded',
            version='AAIC 2026', estimand='校正后较基线变化，原文一位小数')
    add('trial_results', cid+'/cdr-sb-adjusted/low', arm_id=arms[0], comparator_arm_id=arms[1],
        metric='cdr-sb-adjusted', value=-0.54, unit='分', group=pop, origin='published', topic='alzheimers', week=76,
        cutoff='2026-03-11', source_id=release, locator='Biogen · 60 mg Q24W；AAIC p.11 名义 P', version='AAIC 2026',
        formal_test=False, p_value='0.12 (nominal)', estimand='低剂量减安慰剂 · 探索性', primary_test_p=0.21,
        primary_met=False, statistical_source_id=slides)
    add('alzheimer_comparisons', cid, trial_id=trial, source_id=slides, locator='AAIC 2026 pp.7, 9, 11', arm_ids=arms,
        visit='76 周', week=76, stage='early', primary='cdr-dose-response', status='failed', population=pop,
        published_enrollment=416, randomized=None, baseline_cdr=None, dose='60 mg 鞘内 Q24W', eligibility='AD 所致轻度认知障碍或轻度 AD 痴呆',
        observations=[dict(key='cdr-dose-response', p='0.21', unit='P', locator='p.9 MCP-Mod', formal_test=True, met=False, analysis_n=406),
                      dict(key='cdr-sb', values=[1.5,2.1], estimate=-0.54, relative_slowing=26, p='0.12（名义）',
                           visit_n=[55,100], unit='分', locator='AAIC pp.9, 11 · 差值用原文未取整结果', source_id=release)],
        interpretation='全试验随机 416 人，给药 FAS 406 人。低剂量较安慰剂少恶化 0.54 分，名义 P=0.12，不显著。两臂展示值已取整，不能相减还原差值。第 96 周为开放标签延长期，非同期随机安慰剂对照。',
        extension_source_id=extension, extension_week=96, extension_design='open-label')
