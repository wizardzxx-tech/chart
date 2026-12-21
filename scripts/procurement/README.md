# 公开采购回溯与审核

从仓库根目录手动执行。仅使用公开目录、结果页、同站附件。需要 requests、beautifulsoup4。附件解析另需 pypdf 和 openpyxl。

```sh
export PYTHONPATH=scripts
cache=../notice-review/cache
for site in np tl hf ha hh yy; do
  python3 -m procurement.backfill "$site" "$cache" --pages 350 --start 2022-01-01
done
python3 -m procurement.staging "$cache"
python3 -m procurement.attachments "$cache" 20
node scripts/validators/awards.mjs
```

默认复读目录首页，其余使用 URL 缓存。增量更新用 --recent N 复读前 N 页直至衔接既有公告，历史复查用 --refresh。每次复查记录时间、SHA-256、前版哈希，失败保留原件。分站串行，遵守 robots 和限速。不绕过挑战、拒绝访问和登录。日期只对含日期路径按月初筛，合肥链接可能含早期招标日期，需按结果页签的时间再次确认。遇到目录跳月、重复页、空页、404、查询历史上限时记录边界。合肥第 225 至 226 页时间跳档，不能据此证明中间时期没有采购。

- 南平 np 分区县及结果、更正目录。铜陵 tl、淮安 ha 按公开查询表单关键词分页。合肥 hf 按交易中心结果列表关联到中标页签。怀化 hh、岳阳 yy 按静态目录分页。吉林 jl、本溪 bx 仅保留试探适配，未验证可持续访问。
- 缓存路径须位于仓库外。events.jsonl 记录每次请求。staged.json 是未审核候选，queue.json 存放失败、状态变更等线索，funnel.json 区分入口链接和解析标包，重复刊登按链接计入获取量。附件仅在本地拆读，不自动采用，扫描件需人工对照。
- 逐包核对原文标题、品目、数量、单位、报价、供应商、最终版及撤销情况。采购平台辖区不代表医院所在地。复用源哈希和品目行生成的 recordId，按相同项目和包号检查已有公告，发现归属不明的行留在本地。审核后追加到 v2/medical-devices/purchases.json，保留历史行。不同轮次须有重招证据才设置 round。更正或废标未核不自动解除。标包冲突、跨平台近似匹配由明细 CSV 的 decision、suspect、duplicateOf、exclusionReason 追溯。
- amount 保留原阶段金额，数量可用须有可核依据。混包仅经逐行复核才允许 verifiedLine。B 类分项合计必须等于包价。C 类还要有原文 reportedLineAmount。数量核准但无可核金额使用 quantityReviewed，混合配置使用 mixedModels。只累计 amountEligible 行的 lineAmount。缺失配置不推断。技术分组仅使用披露文字。统计月份按结果公告日。

### 区域结果公告和跨期复核

- 手工执行示例为 `python3 scripts/procurement/backfill.py sc ../notice-review/cache --start 2024-01-01 --pages 2`。sc、yz、lyg、sz、ny 采用分站解析，yt、zj 等仅用于目录或线索。目录中断、空结构、校验或访问失败不代表无成交。缓存单独保存，复核同编号、同包及后续更正，再按公告原表和补充说明确定真实台套。严禁把暂存的 holdForReview 自动改为入选。
- 历史文件保持不动。新增已核数据放在 config/procurement/awards-*.json，按批次排序并入站点同一 purchases.json。旧行按 recordId 和 SHA-256 校验后应用 line-checks.json。新增审批要同时检查原始和后续批次。运行 scripts/build/site.py 后验收，直接打开原始 v2 目录仅含旧基准。
- companionLines 是在公告中逐项复核、仅用于整包核账的其他货物，格式为 [品名, 数量, 人民币单价]，每包至多一份。不得用未解释的整包差额填充。只有各行均可验证并且含其他货物后恰等于整包金额才允许按 B 计价。单价推导必须有明确的分项总价、数量和定位。rawQty、rawUnitPrice 保留被补充说明替代的主表原值。
- 在仓库根目录运行 `node scripts/validators/awards.mjs` 验证基线、关联及价格资格。数量分母和有价分母按筛选分别计算。省份、来源、规格和型号配对按同一自然月独立取交集，只描述公开样本。
