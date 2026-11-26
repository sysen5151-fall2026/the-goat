# Wayly NYC 地点数据采集规范（扩展草案）

当前正式目录是 `data/nyc-poi-v1.json`，包含 1010 条记录，其中 1000 条当前已发布、10 条因暂停营业或重复而暂不推荐；逐条来源见 `data/sources/nyc-published-1000-sources-2026-11-23.csv`，字段类型以 `lib/nyc-types.ts` 为准。本规范同时保留未来扩展的采集字段，未入库的字段不能当作当前功能。可以用 CSV 整理候选地点，但仓库没有正式 CSV 导入脚本，且根目录下的 `data/*.csv` 被 Git 忽略；发布前须将审核后的记录写入 JSON 并校验。

**原则：只填有来源的事实；查不到就留空，不要猜。** 当前校验脚本主要检查字段是否存在及基本数值，不会验证网页内容、坐标位置或图片授权。

## A. 当前入库核心字段与采集建议

下表不是 `verify:catalog` 的逐字段校验清单；`expectedSpendSemantics` 在旧记录中可由代码补齐，未来字段另列于 B 节。

| 字段 | 类型 / 格式 | 示例 | 规划器怎么用 |
|---|---|---|---|
| `id` | 小写英文 + 连字符，唯一，发布后不再改 | `brooklyn-bridge` | 保存的行程、AI 白名单都靠它关联 |
| `name` | 官方英文名 | `Brooklyn Bridge` | 展示；用户点名识别（+200 分） |
| `neighborhood` | 街区名 | `DUMBO / Lower Manhattan` | 展示 |
| `latitude` / `longitude` | WGS84 十进制，优先记录可到达入口 | `40.70608` / `-73.99686` | 距离、空间半径、路线；现有记录的坐标精度不完全一致 |
| `interests` | CSV 中用 `\|` 分隔，JSON 中为数组，**第一个是主类别**；15 个值见 `lib/nyc-types.ts` | `landmark\|architecture\|waterfront` | 兴趣匹配、覆盖和分类图；`performance` 在界面显示为 `#shows` |
| `planningAllowanceUsd` | 非负美元数，按 `expectedSpendSemantics` 解释 | `0` | 预算可行性检查；每人参考值乘人数，整团固定值不乘 |
| `expectedSpendSemantics` | `per_person_reference`（每人）/ `group_fixed`（整团固定）/ `free` / `unknown` | `free` | 决定金额乘不乘人数；`unknown` 不会被排进行程。当前 40 条记录未显式填写此字段，代码按金额为 0 时 `free`、否则按每人参考值补齐；`category_estimate` 仅用于运行时地图地点 |
| `priceNote` | 一句话说明钱花在哪 | `Free to walk across.` | 详情页"Budget note" |
| `suggestedMinutes` | 整数，建议停留分钟数 | `45` | 时间窗口、每天几站的计算 |
| `sourceName` | 来源机构名 | `NYC DOT` | 来源页 |
| `sourceUrl` | 官方页面 URL（优先官方网站，其次政府/维基） | `https://www.nyc.gov/...` | 来源页、可点击核验 |
| `reviewedOn` | `YYYY-MM-DD`，核对来源的日期 | `2026-10-05` | 向用户展示；当前没有自动的 180 天复核规则 |
| `accessNote` | 一句话：入口、排队、安检、需要预约等 | `Enter the walkway from City Hall Park...` | 详情页"Access note" |

当前 15 个兴趣标签：`landmark`、`museum`、`park`、`waterfront`、`food`、`coffee`、`library`、`shopping`、`views`、`architecture`、`history`、`art`、`science`、`performance`、`family`。

## B. 可选字段与未来扩展

| 字段 | 格式 | 规划器怎么用 |
|---|---|---|
| `aliases` | `\|` 分隔的常用叫法 | `the met\|met museum` → 用户输入里提到就当成"点名" |
| `keywordTags` | `\|` 分隔的主题词，小写英文 | `skyline\|sunset\|kids\|rainy-day` → 匹配用户"Anything specific?"里的主题（+60 分） |
| `borough` | `Manhattan` / `Brooklyn` / `Queens` / `Bronx` / `Staten Island` | 未来字段；当前 JSON 未保存，也不做区域筛选 |
| `openingHoursText` | 原文抄写，如 `Mo-Th 10:00-17:00; Fr-Sa 10:00-21:00` | 未来字段；当前 JSON 和界面均未使用 |
| `closedWeekdays` | `\|` 分隔：`mon` `tue` `wed` `thu` `fri` `sat` `sun`，**只填官网明确写的固定闭馆日** | 选到闭馆日直接排除；留空 = 未知，不是"每天开" |
| `ticketUrl` | 购票 / 预约链接 | 未来字段；当前界面不提供购票跳转 |
| `reservationRequired` | `yes` / `no` / 留空 | 未来字段；当前界面不据此判断预约状态 |
| `priceSourceUrl` | 价格来源页（和 sourceUrl 不同时填） | 未来字段；当前 JSON 未使用 |
| `wheelchairAccessible` / `accessibilityEvidenceUrl` | 可达性判断及来源 | 未来字段；当前勾选无障碍会返回证据不足，不生成认证路线 |
| `dietaryTags` / `dietaryEvidenceUrl` | 饮食属性及菜单来源 | 未来字段；当前素食请求会返回证据不足；咖啡偏好不等于饮食认证 |
| `address` | 完整街道地址 | 当前可选字段，用于地点信息展示 |

## C. 图片（解决"详情页没图"）

| 字段 | 格式 | 说明 |
|---|---|---|
| `wikipediaTitle` | 英文维基条目标题，原样复制 | **最省事**：填了这个，App 会自动从维基拉主图，`imageUrl` 可以不填 |
| `wikidataId` | `Q` 开头 | 以后做多语言名称、坐标核对 |
| `imageUrl` | 图片直链（https），优先 Wikimedia Commons | 有就优先用它；采集时核对地点是否匹配，并记录授权来源 |
| `imageCreditUrl` | 图片原始页面（Commons 文件页） | 有 `imageUrl` 时必填 |
| `imageLicense` | `CC BY-SA 4.0` / `CC BY 2.0` / `Public domain` 等 | 采集草稿字段，当前 JSON 未保存；商用前仍需逐图确认授权 |

图片回退顺序：`imageUrl` → `wikipediaTitle` 的维基主图 → 本地分类插画。没有直接图片和维基条目的记录也可以使用本地分类插画；当前校验只要求有 `imageUrl` 时同时填写 `imageCreditUrl`。

## D. 审核字段（采集人填，不给用户看）

| 字段 | 格式 | 说明 |
|---|---|---|
| `reviewedBy` | 名字或缩写 | 采集草稿字段，当前 JSON 未保存 |
| `reviewStatus` | `draft` / `reviewed` / `published` / `retired` | 采集草稿字段；当前 JSON 使用布尔值 `published`，只有 `true` 的目录记录进入规划器 |
| `notes` | 自由文本 | 采集草稿字段，当前 JSON 未保存 |

## 采集建议

1. **持续复核**：以 1010 条当前记录的来源、坐标、价格说明和图像授权为基线；逐条来源见 `data/sources/nyc-published-1000-sources-2026-11-23.csv`，按真实使用问题决定复核优先级。
2. **价格**：费用来源与 `priceNote` 对应；查不到价格不要写成免费。`planningAllowanceUsd` 是预算估算，不是门票报价。
3. **坐标**：优先核对可到达入口，记录来源；不要只凭地名推测。
4. **发布**：人工核对后更新 JSON，运行 `npm run verify:catalog`，并在真实地点来源页复查时间、价格及可达性；校验脚本不会代替人工核验。
