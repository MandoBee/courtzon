# D-04 — مقارنة مسارات مصدر الإثبات (Evidence Source Options) — 2026-11-19

> **مستند تحليل وتصميم محلي فقط — D-04: NOT VERIFIED — لا يوجد أي إذن بتنفيذ أو اعتماد — القرار النهائي للمالك**

| الحقل | القيمة |
|---|---|
| المسار | `docs/release/D04_EVIDENCE_SOURCE_OPTIONS_COMPARISON_2026-11-19.md` |
| الحالة | **DOCUMENTATION / DESIGN COMPARISON ONLY — لا تُنفَّذ ولا تُعتمد أي خيار** |
| التاريخ | 2026-11-19 |
| المُعِد | OpenCode — مراجعة محلية قراءة فقط للوثائق والكود المصدري |
| Repository | `C:\Users\mniaz\Desktop\CourtZon-V2` |
| الفرع | `fix/courtzon-live-phase1` |
| أحدث commit معروف | `4b8c29a3` (مُقدَّم من المالك؛ لم تُنفَّذ أوامر Git للتحقق — انظر OD-B10) |
| Method | فحص ثابت (static) للوثائق والكود المحلي القائم. **لا** Live، **لا** HTTP/API، **لا** متصفح، **لا** مصادقة، **لا** قاعدة بيانات أو SQL، **لا** اختبارات، **لا** Docker، **لا** Git |
| الأثر | **لا شيء.** لم يُنشأ أي endpoint أو permission أو audit أو migration أو evidence؛ لم تتغير أي حالة حوكمة |

> **CURRENT GOVERNANCE SUPERSESSION — OWNER DECISIONS 2026-11-22 (إعلان إحالة حوكمة حالي — قرارات المالك):**
> D-04 route is **CLOSED** under `COURTZON_FINISHING_EXECUTION_CHARTER_2026-11-19.md` §3 `:74` — Option A: extract and merge existing documented evidence only; no new endpoint, no new Live verification, no new account inspection, and no new Owner-attestation collection. Owner attestation alone never qualifies as **VERIFIED**; owner-supplied statements already present in existing records are recorded only as **OWNER ATTESTED — NOT VERIFIED**, and **VERIFIED requires independently corroborating evidence**. Sections §3.1, §8 OD-B1 and §9 below are retained as **historical analysis only** and are not re-decided; **OD-B1 is closed under Charter §3**. D-04 remains **NOT VERIFIED**. Nothing in this note authorizes Live access, C8-R2 use, evidence capture, or any status promotion.

---

## 1. Executive Summary (ملخص تنفيذي)

يُقارن هذا المستند مسارين لحل المشكلة الجوهرية في D-04: **لا يوجد حاليًا مصدر إثبات مسموح ضمن D-08 يثبت أي من الخصائص الست لأي من الحسابين المرشحين.** الحسابان هما `TEST_SUPERADMIN` (معرّف `126` تاريخيًا، مع إعادة تأكيد هوية مطلوبة) و`qa.acc@courtzon.test` (معرّف المستخدم **NOT VERIFIED** ولا يُخترع).

- **Option A — الإبقاء على D-08 كما هو:** لا يوفّر أيًا من الخصائص الست بمصدر مسموح (E-01/E-02 إحصاءات تجميعية، وE-02 جسم استجابته محظور). النتيجة العملية: كل الخصائص تبقى **NOT VERIFIED / HISTORICAL ONLY**، وD-04 يبقى **NOT VERIFIED**. المسار آمن حوكميًا وبدون أي تغيير تقني، لكنه **لا يُغلق D-04**.
- **Option B — Amendment محدود جديد:** دراسة مصدر إثبات جديد (يستند إليه A-13 كمرجع مجمد). فحص الكود الفعلي يُظهر أن 5 من 6 خصائص لها أعمدة/منطق حالي في قاعدة البيانات، لكن **الخاصية 6 (UAT Availability) ليس لها أي حقل مرجعي على الإطلاق**، والخاصيتان 2 و3 تحتاجان استعلام قراءة جديدًا لأن `getUserRoles` يُخفي التعيينات المنتهية وغير الفعّالة. Option B يتطلب **تغيير backend** (route + handler + DTO + استعلام مستودع جديد)، و**قرارًا منفصلًا بشأن audit writes**، و**لا يتطلب migration/seed** إذا أُعيد استخدام الجداول القائمة.

**أهم نتيجة:** حتى مع Option B، **لا يمكن إثبات الخاصية 6 تقنيًا** دون أن يعرّف المالك قاعدة مرجعية لها. كما أن **معرّف `qa.acc@courtzon.test`** يجب أن يأتي من المالك قبل أي استهداف دقيق.

**التوصية (غير ملزمة):** المسار **A** كحالة حوكمة صحيحة اليوم، مع إبقاء **B** كدراسة تصميمية مؤجلة لا تُنفَّذ قبل استيفاء شروط §10 وقرار مالك صريح. A-13 يبقى **DESIGN ONLY — FROZEN** ويُقيَّم كمرجع فقط، ولا يُنفَّذ ولا يُعتمد ضمنيًا.

**القرار النهائي للمالك.** هذا المستند يوصي ولا يقرر.

---

## 2. Current D-08 baseline (الخط المعتمد الحالي)

D-08 **UNCHANGED** — القائمة المعتمدة هي E-01 + E-02 فقط:

| ID | Endpoint | القرار | قيد الإثبات |
|---|---|---|---|
| E-01 | `GET /admin/dashboard` | **INCLUDE** | HTTP Status + Request ID + نص واجهة مرئي فقط؛ إحصاءات تجميعية على مستوى المنصة لا تُعرّف أي مستخدم |
| E-02 | `GET /admin/dashboard/trends` | **INCLUDE — تلقائي** | **HTTP Status + Request ID فقط؛ جسم الاستجابة لا يُحتفظ به ولا يُفحص ولا يُنسخ ولا يُسجَّل ولا يُجمع** |
| E-03 | `GET /auth/me` | **EXCLUDE** | لا يُستخدم كحل بديل |
| E-04 | `GET /my/permissions` | **EXCLUDE** | لا يُستخدم كحل بديل |
| E-05 | `GET /my/scopes` | **EXCLUDE** | لا يُستخدم كحل بديل |
| E-06 | `GET /users/:userId/roles` | **EXCLUDE** | لا يُستخدم كحل بديل |

المصادر: `OWNER_DECISION_RECORD_LIVE_READINESS_REVISION_2026-11-19.md` §3.2؛ `LIVE_READONLY_GET_ENDPOINT_ALLOWLIST_PROPOSAL_2026-11-19.md` §2.1/§2.3/§4؛ `D04_OWNER_CONTROLLED_VERIFICATION_METHOD_2026-11-19.md` §1.1 `:27–38`؛ `D08_LIMITED_QA_ACCOUNT_VERIFICATION_AMENDMENT_PROPOSAL_2026-11-19.md` §2 `:40–63`.

---

## 3. Option A — Keep Current D-08 (الإبقاء على الوضع الحالي)

### 3.1 الوصف
لا إضافة، لا توسيع صلاحيات، لا endpoint جديد. E-01 وE-02 فقط. كل خاصية لا يثبتها مصدر مسموح تبقى **NOT VERIFIED**. يعتمد إغلاق D-04 حصرًا على **إقرار المالك (Owner Attestation)** المُعدّ في `D04_OWNER_ATTESTATION_EXECUTION_PROCEDURE_2026-11-19.md` (local untracked draft; NOT VERIFIED).

### 3.2 جدول تقييم Option A (المعايير الـ12)

| # | المعيار | التقييم |
|---|---|---|
| 1 | التغطية الفعلية للخصائص الست | **صفر مطلق**. لا تغطية لأي خاصية بمصدر مسموح؛ كلها NOT VERIFIED / HISTORICAL ONLY |
| 2 | موثوقية مصدر الإثبات | **غير قابل للتطبيق** — لا يوجد مصدر؛ إقرار المالك يُسجَّل كإقرار ولا يرقّي تلقائيًا إلى VERIFIED |
| 3 | مخاطر الخصوصية وتسريب البيانات | **الأدنى**. لا جسم استجابة، لا PII، لا بيانات حسابية تُجمع |
| 4 | الصلاحيات المطلوبة | الحالية فقط (super_admin منصة لـ E-01/E-02)؛ لا صلاحية جديدة |
| 5 | تعديل Backend؟ | **لا** |
| 6 | تعديل Frontend؟ | **لا** |
| 7 | تغيير DB؟ | **لا** |
| 8 | كتابات audit-log؟ | **لا** |
| 9 | مخاطر multi-tenancy / global scope | **لا** — لا استهداف لحساب ولا استعلام عابر للمستأجرين |
| 10 | سهولة الاختبار والتحقق | **لا شيء يُختبر تقنيًا**؛ التحقق الوحيد هو إقرار المالك (خارج نطاق OpenCode عند المصادقة — D-05) |
| 11 | الأثر على D-04 / W1 / §5.5 | D-04 يبقى **NOT VERIFIED**؛ W1 **NOT MET**؛ §5.5 **NOT PASSED** — لا تغيير |
| 12 | القرارات المطلوبة قبل التنفيذ | لا تنفيذ تقني؛ يلزم إقرار المالك للخصائص + معرّف `qa.acc@courtzon.test` + تعريف «الجاهزية» (كلها OWNER DECISION REQUIRED) |

### 3.3 نقاط القوة والضعف
- **نقاط القوة:** صفر مخاطر تقنية أو خصوصية أو حوكمة؛ لا يحتاج أي بوابة؛ متوافق تمامًا مع D-05 وD-08.
- **نقطة الضعف الجوهرية:** **لا يُغلق D-04**؛ ست خصائص تبقى غير مُثبتة؛ لا يوفّر «دليلًا مستقلًا حاليًا» لأي خاصية.

---

## 4. Option B — Design a Limited D-08 Amendment (دراسة amendment محدود)

### 4.1 الوصف
دراسة إضافة **مسار قراءة جديد محدود جدًا** يهدف إلى توفير مصدر إثبات للخصائص الست، مع القيود التي فرضها المالك: GET-only، حسابان محددان فقط، منع bulk/search/pagination/export، استخدام `requirePlatformAdmin()` إن ثبت من الكود، حذف PII، إظهار UNKNOWN دون تحويله إلى FALSE، لا migrations إلا بقرار منفصل، وتقييم audit logging منفصلًا. **A-13 يُقيَّم كمرجع مجمد فقط — لا يُنفَّذ ولا يُعتمد.**

### 4.2 ما ثبت من فحص الكود الفعلي (تنفيذًا لا اسمًا)

| النقطة | الادعاء | نتيجة الفحص الفعلي |
|---|---|---|
| `adminGuard` | كافٍ للحماية؟ | `auth.middleware.ts:80` = `eitherRoleOrPermission(['super_admin','super-admin'], ['platform.admin'])`؛ يستدعي `checkRole`/`checkPermission` في `app.ts:253–280`؛ **كلا الاستعلامين لا يحتويان `organisation_id IS NULL`** → غير كافٍ للنطاق العام الصارم |
| `requirePlatformAdmin()` | موجود ومُبرّر؟ | `auth.middleware.ts:94–112` موجود فعليًا؛ يستدعي `isPlatformAdmin` ثم `hasGlobalPermission(userId,'platform.admin')`؛ يفشل مغلقًا (500) عند خطأ التبعية → **مبرّر وموصى به كـ guard** |
| `isPlatformAdmin` / `hasGlobalPermission` | يفرضان النطاق العام؟ | `org-access.ts:10–24` و`:33–54` — SQL يتضمن صراحةً `r.organisation_id IS NULL` مع `is_active`/`expires_at`/`deleted_at` → **نعم، فعليًا** |
| `/admin/users*` | يستخدم أي guard؟ | `rbac.routes.ts:26–36` يستخدم `adminGuard` (الأضعف)، **ليس** `requirePlatformAdmin()` → فجوة متبقية |
| `/users/:userId/roles` | يستخدم أي guard؟ | `rbac.routes.ts:50` = `superAdminGuard` = `requireRole(...)` بلا نطاق عالمي؛ وهو **E-06 مستبعد** |
| `getUserById` | يعيد الأدوار/الانتهاء/النطاق/`platform.admin`؟ | `rbac.repository.ts:634–659` قائمة أعمدة صريحة: يُعيد `account_status` **و PII كثير** (email، phone، birth_date، last_login_ip، جهات اتصال طوارئ، إلخ)، **ولا** أدوارًا ولا `expires_at` ولا `organisation_id` ولا boolean → **يغطي الخاصية 1 فقط، وبتضخم بيانات عالٍ** |
| `getUserRoles` | يثبت الانتهاء؟ | `rbac.repository.ts:272–285` يُرشّح `ur.is_active = TRUE AND (expires_at IS NULL OR > NOW())` → **يُخفي التعيينات المنتهية/غير الفعّالة**؛ لا يمكن إثبات حالة «منتهٍ» بها |
| `checkPermission` | يثبت `platform.admin` فعّال؟ | `app.ts:266–280` يوحّد المفاتيح عبر كل الأدوار **بدون قيد النطاق**؛ لا boolean؛ لا يُعدّ مصدرًا موثوقًا → `hasGlobalPermission` هو المرجع |
| حقل Availability | موجود؟ | **SOURCE NOT FOUND** في `getUserById` وجدول `users`؛ `coach_availability`/`referee_availability` جداول جدولة أسبوعية لا علاقة لها بالجاهزية → الخاصية 6 **غير قابلة للإثبات تقنيًا** |
| `recordAudit` | هل تسجيل القراءة مسموح؟ | `rbac.controller.ts` يستدعي `recordAudit` في معالجات **التعديل فقط** (`:163…430`)؛ المسار = INSERT في `audit_logs` (`audit-log.repository.ts:17–34`) → **كتابة DB تتطلب موافقة منفصلة**؛ لا يُفترض أنها مسموحة |
| Migration / Seed | مطلوب؟ | الجداول `users`، `user_roles`، `roles`، `role_permissions`، `permissions`، `user_role_scopes` كلها موجودة في الـ baseline → **لا migration/seed** إذا أُعيد استخدامها (A-13 §10.4) |
| Path validation | حالي؟ | `rbac.dto.ts` لا يحتوي مخطط path؛ المعالجات تستخدم `Number(id)` → يلزم مخطط zod صارم جديد (تنفيذ جديد) |

### 4.3 جدول تقييم Option B (المعايير الـ12)

| # | المعيار | التقييم |
|---|---|---|
| 1 | التغطية الفعلية للخصائص الست | **5/6 قابلة للاشتقاق تقنيًا** (1، 2، 3، 4، 5) بشرط استعلام قراءة جديد للخصائص 2 و3؛ **الخاصية 6 = NOT VERIFIABLE** (لا حقل مرجعي) |
| 2 | موثوقية مصدر الإثبات | **عالية للخصائص 1/4/5** (أعمدة/منطق حاكم حالي)؛ **متوسطة للخاصيتين 2/3** (تحتاج استعلامًا جديدًا يعرض كل الصفوف)؛ ** معدومة للخاصية 6** |
| 3 | مخاطر الخصوصية وتسريب البيانات | **متوسطة→عالية إن أُعيد استخدام نقاط النهاية الحالية**؛ **منخفضة** إذا التُزم بردّ محدود بالحقول الست فقط (بلا email/phone/IP/PII) — شرط جوهري |
| 4 | الصلاحيات المطلوبة | `requirePlatformAdmin()` (موجود فعليًا + يفرض النطاق العام) + allowlist صارم لمعرّفين اثنين + تحقق وجود المستخدم؛ **لا صلاحية جديدة** |
| 5 | تعديل Backend؟ | **نعم** — route + handler + DTO path schema + استعلام مستودع جديد + تجميع الرد (A-13 §10.1) |
| 6 | تعديل Frontend؟ | **لا** للـ endpoint نفسه؛ أي واجهة لاحقة تتطلب permission key + sync + `<Can>` + فحص موبايل/UAT (خارج النطاق) |
| 7 | تغيير DB؟ | **لا** عند إعادة استخدام الجداول القائمة؛ أي تغيير مخطط يُسجَّل كقرار منفصل يتطلب موافقة |
| 8 | كتابات audit-log؟ | **نعم إن اعتُبر حدث أمني مطلوبًا** = INSERT في `audit_logs` → **قرار منفصل مطلوب**؛ يمكن الاكتفاء بسجل الطلب الحالي (requestId/status) دون كتابة |
| 9 | مخاطر multi-tenancy / global scope | **مُخفَّفة لكنها حقيقية**: `adminGuard` غير كافٍ؛ `requirePlatformAdmin()` + استعلام `organisation_id IS NULL` يخفّفانها؛ أي استرجاع منظمة/فرع أو `user_role_scopes` يزيدها → يُمنع |
| 10 | سهولة الاختبار والتحقق | **متوسطة**: مصفوفة اختبارات مقترحة في A-13 §11 (20 سيناريو) لكنها **لم تُنفَّذ**؛ تحتاج بيئة وبيانات اختبار مصرّح بها |
| 11 | الأثر على D-04 / W1 / §5.5 | **لا يتغير شيء تلقائيًا**: D-04 NOT VERIFIED، W1 NOT MET، §5.5 NOT PASSED؛ التنفيذ يحتاج بواباته الخاصة |
| 12 | القرارات المطلوبة قبل التنفيذ | كثيرة: OD-B1…OD-B10 في §8 + شروط §10 + موافقة تنفيذ منفصلة |

### 4.4 القيود التي فرضها المالك وكيف عولجت
- **GET-only / منع bulk & search & pagination & export:** يُلزم بألا يقبل المسار أي query parameters، وبـ allowlist معرّفين اثنين، ويرجع 400 لأي معلمة و404 لأي معرّف خارج القائمة.
- **أقل قدر من البيانات:** الرد يقتصر على الحقول الست + `target_user_id` + `evaluated_at_utc` + `verification_status`؛ بلا PII أو أجسام كلية.
- **`requirePlatformAdmin()`:** مبرّر ومثبت من الكود (§4.2)؛ موصى به بدل `adminGuard`.
- **إظهار UNKNOWN دون FALSE:** عند فشل حلّ الصلاحية يُعاد `"unknown"` مع 503، ولا يُخفَّض إلى `false` أبدًا (fail-closed).
- **لا migration/جداول/أعمدة جديدة:** محترم عند إعادة استخدام الجداول القائمة؛ أي استثناء قرار منفصل.
- **audit logging:** عولج منفصلًا (كتابة DB = موافقة منفصلة؛ السجل الحالي كافٍ كدليل ارتباط).
- **A-13:** مرجع مجمد فقط، لم يُنفَّذ ولم يُعتمد.

---

## 5. Six-attribute evidence matrix (مصفوفة الخصائص الست — منفصلة)

 legend: **ESA** = مصدر حاكم حالي · **DAL** = قابل للاشتقاق من منطق حاكم حالي · **RNI** = يتطلب تنفيذًا جديدًا · **NCV** = غير قابل للتحقق حاليًا.

| # | الخاصية | مصدر الإثبات الحالي | هل مسموح ضمن D-08؟ | حالي أم تاريخي؟ | هل يحتاج مصدرًا جديدًا؟ | هل يمكن إثباتها تقنيًا بلا تغيير DB؟ |
|---|---|---|---|---|---|---|
| 1 | Account Status — `account_status` | `users.account_status` (`rbac.repository.ts:641`) | **لا** (E-01/E-02 لا يحملانه؛ `/admin/users[:id]` خارج القائمة) | تاريخي فقط (creation/keep-active) | **نعم** ضمن D-08؛ لا ضمن B (حقل حالي) | **نعم** — ESA، موجود الآن |
| 2 | Assigned Roles | `user_roles` + `roles.name/slug` (`getUserRoles :272–285`) | **لا** (E-06 مستبعد؛ القائمة الجماعية bulk) | تاريخي فقط | **نعم** ضمن D-08؛ ضمن B استعلام قراءة جديد | **نعم تقنيًا** — لكن RNI (getUserRoles يُخفي الصفوف المنتهية) |
| 3 | Role Status / Expiry | `user_roles.is_active`, `expires_at` (`:6596–6597`) | **لا** (E-06 مستبعد ويُخفي الصفوف) | **لا توجد قيمة مسجّلة** لأي حساب | **نعم** ضمن D-08؛ ضمن B استعلام جديد | **نعم تقنيًا** — DAL+RNI (NULL ≠ مفقود) |
| 4 | Global / Platform Scope | `roles.organisation_id IS NULL` (`org-access.ts:15/49`) | **لا** (E-05 مستبعد، مؤسسي فقط؛ E-06 مستبعد) | تاريخي فقط | **نعم** ضمن D-08؛ لا ضمن B (منطق حاكم) | **نعم** — DAL عبر `isPlatformAdmin`/`hasGlobalPermission` |
| 5 | Effective `platform.admin` | `hasGlobalPermission(userId,'platform.admin')` (`org-access.ts:33–54`) | **لا** (E-03/E-04 مستبعدان؛ لا boolean في أي endpoint) | تاريخي (126: لا قيمة؛ qa.acc: `false` مؤرخ 2026-11-18) | **نعم** ضمن D-08؛ ضمن B استدعاء قراءة جديد | **نعم تقنيًا** — DAL+RNI؛ `checkPermission` و`*` غير كافيين |
| 6 | UAT Availability | **لا يوجد حقل مرجعي** (SOURCE NOT FOUND) | **لا** | **NOT VERIFIED** (لا قيمة لا حالية ولا تاريخية موثّقة) | **نعم — وتعريف مرجعي أيضًا** | **لا** — **NCV**؛ لا يمكن إثباتها تقنيًا بلا تعريف مالك |

**استنتاج المصفوفة:** الخصائص 1–5 قابلة للإثبات تقنيًا من الجداول القائمة دون تغيير DB (وإن احتاجت تنفيذ قراءة جديد للخصائص 2/3/5). **الخاصية 6 مستحيلة تقنيًا حتى مع Option B** ما لم يعرّف المالك قاعدة مرجعية موثوقة — ولا يجوز استنتاجها من اسم الدور أو حالة الحساب أو جداول الجدولة.

---

## 6. Privacy and authorization risk comparison (مقارنة الخصوصية والصلاحيات)

| البعد | Option A | Option B |
|---|---|---|
| جمع البيانات | لا شيء | مقصور على 6 حقول + معرّف/وقت/حالة (شرط جوهري) |
| التعرّض لـ PII | **منعدم** | **مرتفع إن استُخدم `/admin/users[:id]`** (email/phone/IP/birth_date/جهات اتصال)؛ **منخفض** بالرد المحدود |
| جسم الاستجابة | E-02 محظور تمامًا | يجب ألا يُحتفظ بأي جسم خام؛ الحقول المسموحة فقط |
| الصلاحية | الحالية | `requirePlatformAdmin()` (أقوى، يفرض النطاق العام) + allowlist |
| نقطة الضعف الصلاحية | لا توجد استهدافات | `adminGuard` غير كافٍ؛ يجب ألا يُستخدم؛ الفجوة موثّقة في `rbac.routes.ts:26–36` |
| IDOR / استهداف عشوائي | غير ممكن | يُمنع بـ allowlist معرّفين + 404؛ معرّف qa.acc **NOT VERIFIED** → يعمل بنمط هدف واحد حتى يقدّمه المالك |
| عابر المستأجرين | غير ممكن | يُخفَّض بمنع أي organisation/branch/`user_role_scopes`؛ `checkPermission` العام غير كافٍ للنطاق |
| UNKNOWN مقابل FALSE | غير مطروح | إلزامي: `unknown` + 503 عند الفشل، لا `false` افتراضيًا |

---

## 7. Backend / Frontend / DB / Audit impact (الأثر التقني)

| البند | Option A | Option B (تقدير تصميمي — لم يُنفَّذ) |
|---|---|---|
| Backend | **لا تغيير** | **نعم**: `rbac.routes.ts` (تسجيل route بـ `requirePlatformAdmin()`)، `rbac.controller.ts` (handler + allowlist)، `rbac.dto.ts` (مخطط path صارم)، `rbac.repository.ts` (استعلام يعرض كل التعيينات)، وريما `rbac.service.ts`. `auth.middleware.ts` لا يتغير إن أُعيد استخدام الـ Guard |
| Frontend | **لا تغيير** | **لا للـ endpoint**؛ أي واجهة لاحقة = permission key + sync + `<Can>` + sidebar + mobile/UAT (خارج النطاق وغير مصرّح) |
| DB / Schema / Migration / Seed | **لا شيء** | **لا migration/seed/جدول/عمود جديد** عند إعادة استخدام الجداول القائمة؛ أي تغيير مخطط = قرار منفصل |
| Audit | **لا كتابات** | سجل الطلب الحالي (`x-request-id` + `onResponse` في `app.ts:125–126,172–183`) كافٍ للارتباط؛ **حدث أمني عبر `recordAudit` = INSERT في `audit_logs` → كتابة DB تتطلب موافقة منفصلة** |
| Permission registry | **لا شيء** | لا permission جديد للـ endpoint؛ أي UI لاحق يحتاج مفتاحًا خاصًا به |
| قابلية إعادة الاستخدام | — | يُفضَّل وحدة `qa-verification` مستقلة لعزل الـ allowlist والرد (A-13 §10.2) — قرار تصميمي للمالك |

---

## 8. Required owner decisions (القرارات المطلوبة من المالك)

| # | القرار | الحالة |
|---|---|---|
| OD-B1 | اختيار Option A أوOption B (أو تأجيل B) — القرار النهائي للمالك | **OWNER DECISION REQUIRED** |
| OD-B2 | إن اختير B: الموافقة على **تنفيذ** ك مهمة منفصلة باختباراتها وحوكمتها (ليس هذا المستند) | **OWNER DECISION REQUIRED** |
| OD-B3 | تقديم معرّف مستخدم موثوق لـ `qa.acc@courtzon.test` وإعادة تأكيد `126` | **OWNER DECISION REQUIRED — لا يُخترع** |
| OD-B4 | تعريف «الجاهزية الحالية للدور المعتمد» (الخاصية 6) بقاعدة مرجعية، أو قبول `unknown/UNAVAILABLE` دائمًا | **OWNER DECISION REQUIRED** |
| OD-B5 | تأكيد استخدام `requirePlatformAdmin()` كـ guard وقبول/رفض فجوة `adminGuard` على `/admin/users*` | **OWNER DECISION REQUIRED** |
| OD-B6 | السماح بكتابة حدث أمني في `audit_logs` أو الاكتفاء بسجل الطلب | **OWNER DECISION REQUIRED** |
| OD-B7 | مسار D-09 وقواعد حفظ أي دليل (لا يُنشأ شيء قبل الموافقة) | **PENDING — OWNER DECISION REQUIRED** |
| OD-B8 | وحدة مستقلة أم توسيع ملفات RBAC؛ واعتماد واحد للمعرّفين أم لكل حساب على حدة | **OWNER DECISION REQUIRED** |
| OD-B9 | أي Live لاحق: D-16 (توقيع/وقت UTC)، Backup person، نافذة D-11، §5.5، W1، وإذن تنفيذ صريح | **PENDING — OWNER DECISION REQUIRED** |
| OD-B10 | تعارض HEAD: `f1fc4d60…` في الوثائق مقابل `4b8c29a3` المُقدَّم من المالك — هل يلزم تحديث وثائقي؟ | **OWNER DECISION REQUIRED** (لم تُجرَ أوامر Git) |

---

## 9. Recommendation with explicit reasoning (التوصية وأسبابها)

**التوصية (غير ملزمة):** اعتماد **Option A كوضع حوكمة اليوم**، وإبقاء **Option B كدراسة تصميمية مؤجلة** لا تُنفَّذ قبل استيفاء §10.

**الأسباب:**
1. **Option A صحيح حوكميًا الآن:** لا يوجد مصدر مسموح لأي خاصية؛ إقرار المالك هو المسار المعتمد أصلاً لـ D-04، ولا يترتب عليه أي مخاطرة تقنية أو خصوصية.
2. **Option B لا يُغلق D-04 تمامًا:** حتى مع التنفيذ، الخاصية 6 تبقى `unknown`؛ لذلك لا يمكن ادعاء «D-04 VERIFIED»؛ أقصى نتيجة واقعية `verification_status: partial`.
3. **Option B يحمل تكلفة وتعقيدًا حقيقيين:** تغيير backend، فجوة `adminGuard` مقابل `requirePlatformAdmin()`، خطر PII إن أُعيد استخدام `/admin/users[:id]`، وكتابة audit محتملة — كلها تحتاج موافقات منفصلة.
4. **A-13 مرجع مجمد فقط:** تصميمه سليم تقنيًا لكنه **DESIGN ONLY — FROZEN**؛ لا يُنفَّذ ولا يُعتمد ضمنيًا، ويجب تقييمه كمرجع فقط كما هو مطلوب.
5. **المعرّف والجاهزية ناقصان:** بدون معرّف `qa.acc@courtzon.test` وتعريف «الجاهزية»، حتى Option B يعمل جزئيًا (هدف واحد + خاصية 6 مجهولة).

**القرار النهائي للمالك.** لا يتخذ OpenCode القرار، ولا يُرفع أي حالة بناءً على هذه التوصية.

---

## 10. Conditions that must be satisfied before any implementation (شروط ما قبل أي تنفيذ)

لا يجوز بدء أي تنفيذ (بما فيه Option B أو A-13) قبل تحقيق **كل** ما يلي:

1. **قرار مالك صريح** باختيار المسار وتفويض مهمة تنفيذ منفصلة (OD-B1/OD-B2).
2. **معرّف مستخدم موثوق** لـ `qa.acc@courtzon.test` من مصدر المالك، وإعادة تأكيد `126` (OD-B3).
3. **تعريف مرجعي موثوق** للخاصية 6 أو قبول `unknown` دائمًا (OD-B4).
4. **تأكيد الـ guard:** استخدام `requirePlatformAdmin()` وعدم استخدام `adminGuard` لهذا الغرض (OD-B5).
5. **حماية الخصوصية:** رد محدود بالحقول الست فقط، بلا PII أو أجسام خاملة، مع رفض أي query parameters و allowlist صارم.
6. **قرار audit منفصل:** إما الاكتفاء بسجل الطلب أو الموافقة صراحةً على كتابة `audit_logs` (OD-B6).
7. **D-09:** مسار وموافقة حفظ الأدلة قبل أي التقاط (OD-B7).
8. **لا مخطط جديد:** تأكيد عدم الحاجة إلى migration/جدول/عمود؛ أي استثناء قرار منفصل.
9. **بوابات Live:** D-16 موقّع، Backup person، نافذة D-11 UTC، عبور §5.5، موافقة W1، وإذن تنفيذ صريح — كلها **PENDING** اليوم (OD-B9).
10. **اختبارات:** مصفوفة أمنية منفصلة (A-13 §11) في بيئة مصرّح بها وبيانات اختبار مخصصة؛ لم تُنفَّذ أي منها.
11. **الفصل بين التصميم والتنفيذ:** إبقاء A-13 **DESIGN ONLY — FROZEN**؛ لا اعتماد ضمني ولا تنفيذ تلقائي.

---

## 11. Explicit non-authorization statement (تأكيد عدم التنفيذ)

هذا المستند **لا يُجيز أي شيء**. D-08 **UNCHANGED** (E-01/E-02 فقط)؛ لا endpoint مُضاف ولا مُعاد تصنيفه؛ A-13 يبقى **DESIGN ONLY — FROZEN**؛ لا implementation ولا Live معتمد.

**لم يُنفَّذ:** الوصول إلى Hostinger Live، أو أي HTTP/API/متصفح/Playwright، أو أي مصادقة أو OTP أو استخدام/فحص كلمات مرور ورموز و cookies و tokens، أو أي قاعدة بيانات أو SQL، أو أي استخدام لـ E-03/E-04/E-05/E-06 أو `/admin/users/:id` أو `UserEditModal`، أو أي تعديل كود/schema/migration/seed/وثيقة موجودة، أو أي Docker أو Build أو Tests، أو أي Git add/commit/push، أو إنشاء مجلد/ملف evidence، أو رفع أي حالة حوكمة، أو الادعاء بأي تحقق.

**الحالات كما هي — دون تغيير:** 56% · Phase 6 = 5/10 · Phase 7 = 10% · D-04 **NOT VERIFIED** · D-08 **UNCHANGED** · A-13 **DESIGN ONLY — FROZEN** · W1 **NOT MET** · §5.5 **NOT PASSED** · D-16/D-09/Backup/D-11 **PENDING** · UR-03/UR-07 **BLOCKED** · Live deployment وwrite-enabled UAT **NOT AUTHORIZED**.

**ملف واحد فقط أُنشئ** — هذا المستند — ولم يُعدَّل أي ملف آخر. لم تُخترع أي قيمة مفقودة (معرّف qa.acc، وقت، توقيع، أو قيمة `platform.admin`)؛ سُجّلت كلها **NOT VERIFIED / OWNER DECISION REQUIRED**.

**STOP.** بانتظار قرار المالك. لا تنفيذ ولا Live ولا Git.

---

### ملحق — المصادر التي رُوجعت فعليًا (قراءة محلية فقط)

| الملف | ما استُخدم منه |
|---|---|
| `docs/release/D04_ACCOUNT_EVIDENCE_RECONCILIATION_2026-11-19.md` | §2–§6 مصفوفات الخصائص، المصادر S1…S23، Missing M1…M9 |
| `docs/release/D04_OWNER_CONTROLLED_VERIFICATION_METHOD_2026-11-19.md` | §1.1 القائمة المعتمدة؛ §2–§4 فحص المصادر؛ §3 مصفوفة التغطية |
| `docs/release/D04_OWNER_ATTESTATION_EXECUTION_PROCEDURE_2026-11-19.md` (local untracked draft; NOT VERIFIED) | §12 نموذج الإقرار الكامل (الخيار 1)؛ الحالات المحفوظة |
| `docs/release/D08_LIMITED_QA_ACCOUNT_VERIFICATION_AMENDMENT_PROPOSAL_2026-11-19.md` | §2 الخط الحالي؛ §4–§7 فحص الكود والاقتراحات؛ §9–§10 الفجوات والقرارات |
| `docs/release/A13_MINIMAL_DATA_VERIFICATION_ENDPOINT_TECHNICAL_DESIGN_2026-11-19.md` | §1.1–§1.3 الخلاصات؛ §3–§4 خريطة المصادر؛ §5–§10 الرد والـ guard والأثر؛ §14 التوصية (مرجع مجمد) |
| `docs/release/COURTZON_RELEASE_PROGRESS.md` | §33.5 W1 NOT MET؛ §33.6 56%؛ §38.2 UR-03/UR-07 وخصائص qa.acc |
| `docs/release/COURTZON_TEST_CONSTITUTION.md` | §3 حدود Live؛ §5.5 بوابة الانتقال؛ §12 قواعد الاعتماد الصريح |
| `backend/src/shared/middleware/auth.middleware.ts` | `:28–56`, `:63–80` (`adminGuard`), `:94–112` (`requirePlatformAdmin`) — تنفيذ فعلي |
| `backend/src/shared/middleware/org-access.ts` | `:10–24` (`isPlatformAdmin`), `:33–54` (`hasGlobalPermission`) — SQL يفرض `organisation_id IS NULL` |
| `backend/src/app.ts` | `:253–280` (`checkRole`/`checkPermission` بلا قيد نطاق)؛ `:125–126,172–183` (سجل الطلب) |
| `backend/src/modules/rbac/presentation/rbac.routes.ts` | `:26–36` (`/admin/users*` بـ `adminGuard`)؛ `:50` (`/users/:userId/roles`)؛ `:66–68` (dashboard) |
| `backend/src/modules/rbac/infrastructure/repositories/rbac.repository.ts` | `:272–285` (`getUserRoles` يُخفي المنتهية)؛ `:634–659` (`getUserById` أعمدة + PII) |
