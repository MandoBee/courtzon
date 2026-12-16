# BRF-01 — خطة معالجة المخلفات التاريخية لإشعارات digest

**نوع المستند:** خطة تحقيق ومعالجة — **تخطيط فقط، غير منفذة**
**الحالة:** **RESOLVED/CLOSED — 2026-12-16 (owner-authorized formal closure — TD-16 criteria MET)؛ سجل التخطيط/الأدلة محفوظ؛ PLANNING/EVIDENCE RECORD — NOT EXECUTED؛ لا تفويض كتابة بيانات**
**تاريخ ووقت القياس (UTC كما يراه الإنتاج):** `2026-12-15T23:26:43Z` – `2026-12-15T23:32:36Z` (آخر فحص صحة للحاويات: `2026-12-15T23:29:58Z`)
**الفرع:** `fix/courtzon-live-phase1` — HEAD `49bb03544fb6f8dc95284e91c5c3004b06827072`
**الإنتاج:** commit `49bb03544fb6f8dc95284e91c5c3004b06827072`، Coolify deployment `1551` (خلفه `1550` على commit الإصلاح `1976d80fd18058dd9e2983a1b2bc52135ff6e421`)
**حالة BRF-01 الرسمية (مغلقة رسميًا 2026-12-16):** **RESOLVED/CLOSED — 2026-12-16** (كانت PARTIALLY VERIFIED / OPEN — High قبل الإغلاق؛ السجل التاريخي محفوظ)
**حالة Phase 8 (غير معدلة):** المهام 10/10، الحالة `IN_PROGRESS`، القبول **NOT MET**؛ الإجمالي **80/100 (80%)**؛ Phase 9 gated.
**قرار المالك (مسجل 2026-12-16):** **APPROVED — Alternative A — Retain All**؛ تبقى جميع السجلات التاريخية المرتبطة دون تغيير، ولا يوجد تفويض لأي كتابة بيانات أو تنظيف أو أرشفة. **لا تمنح هذه الخطة أي تفويض كتابة.**
**أثر الموافقة على TD-16:** معيار **backlog cleanup plan approved** أصبح **مستوفى** بهذه الموافقة (خطة الاحتفاظ الكامل A)؛ وبعد إعادة مطابقة أدلة المراقبة التاريخية في §20 أصبح معيار live `>=2` hourly cycles **MET** كذلك؛ جميع معايير الإغلاق الثلاثة مدعومة بالأدلة الموجودة، وتم تنفيذ **الإغلاق الرسمي بموافقة المالك في 2026-12-16 (§21)** — **BRF-01 أصبحت RESOLVED/CLOSED — 2026-12-16** مع الاحتفاظ الكامل بالمخلفات التاريخية وكل السجلات المرتبطة دون تعديل.

> **إقرار حاسم:** هذه المهمة كانت **تحقيقًا وتخطيطًا للقراءة فقط**. لم يُنفَّذ أي INSERT أو UPDATE أو DELETE أو REPLACE أو TRUNCATE أو DDL أو migration أو seed أو temp table أو stored procedure. لم تُلمس أي بيانات إنتاجية أو Redis أو طوابير أو مدفوعات أو حاويات أو backups.

---

## 1. الملخص التنفيذي

1. **الوضع الحالي مستقر بعد إصلاح الكود:** آخر إشعار `system:digest` أُنشئ في `2026-12-15 21:00:05 UTC` (قبل نشر إصلاح `1550` عند `2026-12-15T21:30:18Z`). الفحص الحالي عند `2026-12-15T23:26:43Z` لا يُظهر أي إشعار digest جديد منذ ذلك الحين، ولا أي نمو بعد نشر الإصلاح، بما يتسق مع دورتي المراقبة الطبيعيتين (`22:00:00Z` و`23:00:00Z`) اللتين سجلتا `users=0` و`0` إشعار/delivery جديدين.
2. **المخلفة التاريخية الحالية (قياس مباشر):**
   - إجمالي `notifications`: **88,514** (منها **868** إشعارًا غير digest، و**87,646** `system:digest`).
   - `system:digest`: **87,646** إجمالي، **87,643** غير مقروء، **3** مقروء، **0** soft-deleted، **0** archived، **0** expired، عبر **108** مستخدمين.
   - `notification_delivery` المرتبطة بـ digest: **87,646** كلها `in_app` و`queued` و`attempts=0` (لا `processing`/`sent`/`delivered`/`failed`/`dead_letter`، ولا timestamps لهذه الحالات).
   - `notification_audit_trail` المرتبطة بـ digest: **87,646** حدثًا، كلها `created`.
   - `notification_analytics` المرتبطة بـ digest: **87,649** (87,646 `digested` + 3 `read`).
   - `published_events` (outbox) تحتوي **11** إشارة `notification:delivered` مرتبطة بـ **11** إشعار digest (لمستخدمَين اثنين).
3. **اكتشافات سلامة مهمة:**
   - لا توجد مفاتيح أجنبية (FKs) من `notification_delivery` أو `notification_audit_trail` أو `notification_analytics` أو `notification_dead_letter_queue` أو `notification_digest_windows` أو `notification_ab_results` أو `notification_queue` إلى `notifications`. هذه روابط منطقية/تاريخية مقصودة حسب سياسة العلاقات التاريخية، لكنها تعني أن حذف `notifications` لا يحذف التابعين تلقائيًا.
   - توجد بالفعل **162** حالة orphan في `notification_delivery` و**162** في `notification_analytics` و**528** في `notification_audit_trail`، كلها مرتبطة بـ `notification_id` واحد غير موجود حاليًا و**82** مستخدمًا (تواريخ `2026-10-04` إلى `2026-12-04`). أصلها غير معروف ويجب حمايتها وعدم إدخالها في أي تنظيف عشوائي.
   - **11** إشعار digest لها إشارات outbox فعلية (`notification:delivered`)؛ يجب حمايتها وعدم حذفها بوصفها مجرد loop rows.
   - لا يوجد أي سجل `system:digest` يحمل `related_entity_type` أو `related_entity_id` (مفتاح التشغيل الحتمي `digest_run` أُضيف بعد الإصلاح فقط، ولم يُنشأ أي digest جديد بعده؛ العدد الحالي keyed = **0**).
4. **القيود الحاكمة للقرار:**
   - **أصل السجلات التاريخية غير قابل للإثبات فرديًا** من البيانات المخزنة: كلها `system:digest` بقالب واحد (`template_id=53`, `version=1`)، `related_entity_type IS NULL`، ولا يوجد run/job correlation محفوظ. النمط الزمني (1051 دفعة عبر 108 مستخدمين، 108/ساعة، 216 عند 08:00) يدعم بقوة أنها من الحلقة، لكن لا يمكن إثبات أن كل صف بعينه ليس digest مشروعًا. لذلك تُعامل افتراضيًا كـ **unknown-origin / محمية**.
   - **سياسة الاحتفاظ بالتدقيق غير محسومة:** `notification_audit_trail` يحتوي 87,646 حدث digest؛ وسياسة `notification_cleanup_policies` كلها **معطلة** (`is_enabled=0` لجميع السياسات السبع، `last_run_at=NULL`, `deleted_count=0`)، كما أن Observability O7 يسجل غياب سياسة retention لـ `audit_logs`/`notification_audit_trail`. لا يوجد قرار مالك/امتثال محدد لمدة الاحتفاظ أو السماح بحذف سجل التدقيق.
   - **مسار الاسترداد الحالي غير مُثبت:** توجد نسختان مشفرتان حديثتان في `/app/backups` مع sidecar SHA-256 وتحقق hash ناجح (للقراءة فقط)، لكن **لم يُجرَ restore drill للنسخ الحالية**؛ توثيق الاستعادة السابق (2026-10-04) يخص نسخة/بيئة أخرى. `log_bin=ON` و`binlog_format=ROW` و`gtid_mode=OFF` و`binlog_expire_logs_seconds=2592000` (30 يومًا)؛ PITR ممكن نظريًا لكنه غير مُختبر وغير مفوض.
5. **التوصية:** **البديل A — الإبقاء الكامل على جميع السجلات التاريخية (Retain All)** كقرار فوري آمن ووحيد مبرر حاليًا. لا تُوصى بأي معالجة فيزيائية (C) الآن؛ ولا يُنصح بالبديل B (الأرشفة المنطقية عبر `deleted_at`) إلا إذا طلب المالك لاحقًا تقليل إزعاج unread/UI مع تفويض كتابة منفصل وقبول أثره على ظهور السجل للمستخدم. الخطة تعرض تصميمًا محميًا لأي تنفيذ مستقبلي (بعد موافقة صريحة) دون تنفيذه.

---

## 2. القياسات الحالية للـbacklog وتوقيت القياس

### 2.1 ظروف القياس والتحقق من القراءة فقط

| البند | القيمة |
|---|---|
| وقت الاستعلام الرئيسي (DB UTC) | `2026-12-15T23:26:43Z` (والاستعلامات التكميلية حتى `23:32:36Z`) |
| السيرفر | MySQL **8.0.46**، قاعدة `courtzon_v3` |
| جلسة القراءة | `SET SESSION TRANSACTION READ ONLY` — و`@@transaction_read_only=1` مُتحقق منه |
| ملاحظة شفافية | `@@read_only=0` على السيرفر (السيرفر ليس read-only عالميًا)، لكن **كل جلسات القياس** كانت مفروضة read-only؛ ولم يصدر أي أمر كتابة |
| المنطقة الزمنية | `@@time_zone=SYSTEM`, `@@system_time_zone=UTC` |
| نوع الاستعلامات | SELECT تجميعية فقط؛ **بدون** user IDs أو emails/phones أو محتوى إشعارات، وبدون temp tables/FOR UPDATE/إجراءات |
| حالة النشر وقت القياس | commit `49bb03544fb6f8dc95284e91c5c3004b06827072`؛ 4 حاويات healthy؛ public/API health 200 (آخر تحقق `23:29:58Z`) |

### 2.2 أعداد `notifications` و`system:digest` (القياس المباشر)

| المؤشر | القيمة الحالية | ملاحظات |
|---|---:|---|
| إجمالي `notifications` | **88,514** | min created `2026-10-04 21:50:29`، max `2026-12-15 21:00:05` |
| `notifications` غير المقروء | **88,501** | — |
| `notifications` المقروء | **13** | منها 3 digest |
| إجمالي `system:digest` | **87,646** | min `2026-11-01 08:00:00`، max `2026-12-15 21:00:05` |
| `system:digest` غير المقروء | **87,643** | — |
| `system:digest` المقروء | **3** | — |
| `system:digest` soft-deleted / archived / expired | **0 / 0 / 0** | — |
| مستخدمو digest المميزون | **108** | من أصل 116 مستخدمًا في تقرير P8-04 التاريخي؛ القياس الحالي لا يعدّ المستخدمين الكليين |
| مدى IDs | min `857`، max `89088` | — |
| `system:digest` بفئة resolved | `notification_categories.slug='system'` لجميع الصفوف | عمود `notifications.category_slug` قيمته NULL لكل الصفوف؛ الفئة تُستمد من `category_id` |
| قالب digest | `template_id=53`, `template_version=1` لجميع الصفوف | — |
| priority / type / is_pushed | `normal` / `info` / `0` لجميع الصفوف | — |
| organization_id / branch_id / sender_id غير NULL | **0 / 0 / 0** | كلها platform/system rows بلا tenant |
| `related_entity_type` / `related_entity_id` | NULL لجميع الصفوف (**0** keyed) | لا يوجد `digest_run` تاريخي؛ الإصلاح يضيفه مستقبلًا فقط |
| `system:digest` بعد `2026-12-15 21:00:05` | **0** | — |
| `system:digest` بعد نشر الإصلاح `2026-12-15 21:30:18` | **0** | — |
| `system:digest` بعد `2026-12-15 22:00:00` | **0** | — |
| `notifications` قبل `2026-11-01` / بعد `2026-12-15 23:00` | **0 / 0** (للـdigest) | نافذة القياس التاريخية `2026-11-01 00:00:00`–`2026-12-15 23:00:00 UTC` تحتوي جميع الـ87,646 |

### 2.3 التوزيع والتكرار (بدون كشف User IDs)

| المؤشر | القيمة |
|---|---:|
| صفوف digest لكل مستخدم | min **23**، max **1,101**، متوسط **811.54** (108 مستخدمين) |
| عدد دفعات الساعة/الدقيقة | **1,051** دفعة |
| حجم الدفعة (دقيقة) | min **73**، max **216**، متوسط **83.39** |
| دفعات الساعة بقيمة 108 / 216 / >108 / <108 | **21 / 1 / 49 / 981** |
| آخر الساعات حتى الإصلاح | `2026-12-15 20:00` =108، `21:00` =108 (آخر created `21:00:05`)؛ `08:00` =216 |
| تكرار user-hour | 83,743 زوج (مستخدم، ساعة): **79,840** مفرد، **3,903** مكرر (الحد الأقصى 2)، **7,806** صفًا في الأزواج المكررة |
| توزيع التكرار داخل الساعة | `08:00`: 3,348 زوجًا/6,696 صفًا؛ `09:00`: 555 زوجًا/1,110 صفًا فقط |
| تكرار user-day | 3,594 زوج (مستخدم، يوم): 4 مفرد فقط، **3,590** متعدد (حتى **26**/يوم)، 87,642 صفًا |
| مستخدمو unread-digest-only (تعريف all-time الصارم) | **0** (لأن الـ108 لديهم أيضًا إشعارات أخرى غير مقروءة قديمة) |
| مستخدمو digest + غير digest unread | **108** |
| مستخدمو digest غير المقروء | **108** |

**تفسير التكرار:** التكرار داخل نفس الساعة يقع فقط عند `08:00` و`09:00` UTC (توافق/تداخل hourly مع daily أو إعادة تشغيل/دفعة إضافية)، بحد أقصى صفين لكل مستخدم/ساعة. لا يوجد حقل run/job محفوظ يسمح بتحديد أي الصفين «الأصلي/المشروع» وأيهما «المكرر». التكرار اليومي المتعدد يعكس بطبيعته الحلقة الساعية.

### 2.4 Delivery

| المؤشر | القيمة |
|---|---:|
| إجمالي `notification_delivery` | **88,472** |
| queued / processing / sent / delivered / failed / dead_letter | **87,652 / 0 / 0 / 820 / 0 / 0** |
| delivery المرتبطة بـ digest | **87,646** (كلها `in_app`, `queued`, `attempts=0`, `max_retries=3`) |
| digest delivery بها processing_at / sent_at / delivered_at / read_at / clicked_at / error_message | **0 / 0 / 0 / 0 / 0 / 0** |
| digest notifications بلا delivery | **0** |
| digest notifications بأكثر من delivery | **0** |
| digest delivery لمستخدم غير موجود | **0** |
| تناقض user_id بين delivery وإشعارها | **0** |
| orphans غير digest (delivery بلا notification) | **162** (كلها `in_app/delivered`، 1 `notification_id` مفقود، 82 مستخدمًا، 2026-10-04→2026-12-04) |
| DLQ | **0** |

**ملاحظة جوهرية:** سجلات digest delivery ليست محاولات إرسال خارجية معلقة؛ كود `handleProcessNotificationDigest` ينشئ delivery `queued` ثم عند online يستدعي `deliverToChannel('in_app', ...)` مباشرة **دون** تحديث حالة delivery إلى delivered. لا يوجد worker يستدعي `getPendingDeliveries`، كما أن حدث MySQL الوحيد المتعلق بالإشعارات `ev_process_notification_queue` يحدّث جدول `notification_queue` القديم (0 صفوف) فقط ولا يمس `notification_delivery`. لذلك `queued` هنا تعني سجلًا دفتريًا تاريخيًا، وليست طابور إرسال نشطًا.

### 2.5 Audit Trail / Analytics / Outbox / Cleanup

| الجدول | الإجمالي | المرتبط بـ digest | تفاصيل إضافية |
|---|---:|---:|---|
| `notification_audit_trail` | **90,154** | **87,646** | digest audit كلها `created`؛ توزيع الكل: `created` 87,652، `delivered/processing/queued` 820 لكل منها، `duplicate_suppressed` 42؛ **0** digest missing audit |
| `notification_analytics` | **88,477** | **87,649** | digest: `digested` 87,646 + `read` 3؛ **0** digest missing analytics |
| `published_events` (outbox) | **7,062** | **11** | 11 إشارة `notification:delivered` لـ 11 إشعار digest (مستخدمان، 2026-11-02→2026-12-13)؛ لا يوجد event_name يحتوي digest |
| `processed_events` | **95** | **0** | لا توجد إشارات processed لـ digest |
| `notification_dead_letter_queue` | **0** | **0** | — |
| `notification_digest_windows` | **0** | — | `is_aggregated=0/1` = 0/0 |
| `notification_ab_results` | **0** | **0** | — |
| `notification_queue` (legacy) | **0** | **0** | — |
| `audit_logs` (general) | **996** | **0** | 0 rows entity_type='notification' أو action يشير لـ notification/digest؛ لا علاقة مباشرة |
| orphans audit | 528 خارج digest | — | 528 rows لـ 1 `notification_id` مفقود، 82 مستخدمًا: delivered/processing/queued 162 لكل منها + duplicate_suppressed 42؛ 2026-10-04→2026-12-04 |
| orphans analytics | 162 خارج digest | — | 162 rows `delivered/in_app` لـ 1 `notification_id` مفقود، 82 مستخدمًا؛ نفس نطاق التواريخ |

### 2.6 سياسات التنظيف والحجم

- سياسات `notification_cleanup_policies` الحالية (7 صفوف): كلها **`is_enabled=0`**، `last_run_at=NULL`، `deleted_count=0`:
  - `expired_notifications` → `notifications` (90 يومًا)
  - `old_analytics` → `notification_analytics` (30 يومًا)
  - `old_delivery_logs` → `notification_delivery` (60 يومًا)
  - `old_digests` → `notification_digest_windows` (30 يومًا؛ **ليس** إشعارات digest)
  - `resolved_dead_letters` → `notification_dead_letter_queue` (30 يومًا)
  - `old_audit_trail` → `notification_audit_trail` (180 يومًا)
  - `old_ab_results` → `notification_ab_results` (90 يومًا)
- مهمة `run_cleanup` تُسجّل يوميًا `0 4 * * *` UTC لكنها لا تحذف شيئًا لأن جميع السياسات معطلة.
- **الحجم التقريبي المخصص (information_schema، وليس عدد الصفوف الدقيق):**
  - `notifications`: بيانات 16,302,080 B + فهارس 27,967,488 B ≈ 44.3 MB (≈42.2 MiB)؛ `data_free` ≈4.2 MB.
  - `notification_delivery`: 4,734,976 + 8,962,048 ≈ 13.7 MB (≈13.1 MiB)؛ `data_free` ≈5.2 MB.
  - `notification_audit_trail`: 5,783,552 + 11,059,200 ≈ 16.8 MB (≈16.1 MiB).
  - `notification_analytics`: 4,734,976 + 6,864,896 ≈ 11.6 MB (≈11.1 MiB).
  - مجموع الجداول الأربعة ≈ **86.4 MB (≈82.4 MiB)** مخصصة؛ الحذف المنطقي/الفيزيائي للصفوف لا يعيد المساحة للـOS تلقائيًا دون rebuild/OPTIMIZE (DDL غير مصرح به).

---

## 3. مقارنة الأعداد التاريخية بالحالية

| المؤشر | P8-04 تاريخي (`2026-12-15T15:44Z`) | خط أساس المراقبة (`2026-12-15T21:56:53Z`) | القياس الحالي (`2026-12-15T23:26:43Z`) | الفرق التاريخي→الحالي |
|---|---:|---:|---:|---:|
| إجمالي `notifications` | 87,866 | 88,514 | **88,514** | +648 |
| إجمالي `system:digest` | 86,998 | 87,646 | **87,646** | +648 |
| `system:digest` غير المقروء | 86,995 | 87,643 | **87,643** | +648 |
| إجمالي `notification_delivery` | 87,824 | 88,472 | **88,472** | +648 |
| delivery queued / delivered | 87,004 / 820 | 87,652 / 820 | **87,652 / 820** | +648 queued |
| `notification_audit_trail` | 89,506 | لم يُقس في baseline المراقبة | **90,154** | +648 (مطابق لـ6 دفعات ساعية ×108) |
| `system:digest` keyed (`digest_run`) | 0 | 0 | **0** | 0 |
| `notification_digest_windows` | 0 | 0 | **0** | 0 |

**الاستنتاج:** الزيادة من `15:44Z` إلى `21:00:05Z` هي **648** = 6 دفعات ساعية ×108 مستخدمًا (16:00–21:00 UTC). توقف النمو تمامًا بعد آخر إنشاء `21:00:05Z` وقبل نشر إصلاح `1550` (`21:30:18Z`)، ثم ثبتت جميع الأعداد في baseline المراقبة (`21:56:53Z`) وفي القياس الحالي (`23:26:43Z`). القياس الحالي هو المرجع التنفيذي؛ الأرقام التاريخية ليست تقديرًا للتنفيذ.

---

## 4. مخطط قاعدة البيانات الفعلي وخريطة العلاقات

### 4.1 الجداول المرتبطة بالإشعارات (Production `information_schema`)

| الجدول | الدور | FK/علاقات | عدد الصفوف الحالي |
|---|---|---|---:|
| `notifications` | الإشعارات؛ تحمل `event_name`, `category_id`, `related_entity_type/id`, `is_read`, `deleted_at`, `archived_at`, `expires_at`, `created_at` | `user_id`→`users.id` **ON DELETE CASCADE** (`fk_notif_user`)؛ `category_id`→`notification_categories.id` SET NULL؛ `action_id`→`notification_actions.id` SET NULL؛ **لا FK داخلية إلى delivery/audit/analytics** | 88,514 (منها 87,646 digest) |
| `notification_delivery` | سجل حالة delivery لكل قناة | **لا FK** إلى `notifications` أو `users` | 88,472 |
| `notification_audit_trail` | سجل أحداث دورة حياة الإشعار | **لا FK** | 90,154 |
| `notification_analytics` | أحداث تحليلات التسليم/الفتح | **لا FK** | 88,477 |
| `notification_dead_letter_queue` | سجل رسائل فاشلة قابلة للإعادة | **لا FK** | 0 |
| `notification_digest_windows` | نوافذ digest التي أنشأتها أحداث العمل `digestable` | **لا FK** | 0 |
| `notification_ab_results` | نتائج A/B المرتبطة بـ `notification_id` | **لا FK** | 0 |
| `notification_queue` (legacy) | طابور إشعار قديم | `user_id`→`users.id` CASCADE؛ لا FK للإشعار | 0 |
| `published_events` | Outbox للأحداث | `aggregate_type='notification'` و`aggregate_id` نصي = notification ID (بدون FK) | 7,062 (منها 11 digest refs) |
| `processed_events` | منع تكرار معالجة المشتركين | `event_id` نصي مرتبط بـ published_events | 95 (0 digest) |
| `audit_logs` | التدقيق العام | `entity_type`/`entity_id` بلا FK للإشعارات | 996 (0 notification/digest) |
| `notification_cleanup_policies` | إعدادات الاحتفاظ | — | 7 (كلها معطلة) |

- **الإجمالي الفعلي للـFKs المرتبطة بـ notifications:** ثلاثة مفاتيح صادرة فقط (`fk_notif_user` CASCADE، `fk_notif_category` SET NULL، `fk_notif_action` SET NULL). **لا يوجد أي جدول يشير إلى `notifications` بمفتاح أجنبي وارد.**
- **Triggers:** 19 trigger على مستوى القاعدة، **0** منها على جداول notification. **Routines:** لا routines بإشعارات.
- **Events:** `event_scheduler=ON`؛ `ev_cleanup_expired_sessions` (غير متصل) و`ev_process_notification_queue` (كل دقيقة؛ يحدّث `notification_queue` القديم فقط، 0 صفوف؛ لا يمس delivery/digest).
- **الفهارس ذات الصلة:** `notifications` لديها `PRIMARY(id)`, `idx_notifications_event(event_name)`, `idx_created(created_at)`, `idx_user_read`, `idx_user_created`, وغيرها؛ `notification_delivery` لديها `idx_delivery_notification(notification_id)` و`idx_delivery_status`؛ `notification_audit_trail` لديها `idx_audit_notification(notification_id,lifecycle_event)`؛ `notification_analytics` لديها `idx_analytics_notification(notification_id)`. لا يوجد فهرس يبدأ بـ `created_at` في audit/analytics (يرتبط بملاحظتي QPF-03/QPF-04).
- **ملاحظة utf8mb4/حدود الحجم:** الجداول الكبيرة ~90k صف فقط؛ أي عملية دفعات ستستهدف PK/فهارس `notification_id` المذكورة أعلاه.

### 4.2 خريطة الاعتماد المنطقي (Logical Dependency Map)

```
notifications (id)
├── notification_delivery.notification_id        (no FK; 87,646 digest + 162 orphan)
├── notification_audit_trail.notification_id     (no FK; 87,646 digest + 528 orphan)
├── notification_analytics.notification_id       (no FK; 87,649 digest + 162 orphan)
├── notification_ab_results.notification_id      (no FK; 0 rows)
├── notification_queue.notification_id            (no FK; 0 rows)
├── published_events.aggregate_id (type='notification') (no FK; 7,062 total, 11 digest refs)
├── notifications.user_id → users.id CASCADE       (108 digest users)
├── notifications.category_id → notification_categories.id SET NULL
├── notifications.action_id → notification_actions.id SET NULL
└── notifications.template_id → notification_templates (logical only, no FK)
```

- **`users`:** حذف مستخدم يحذف إشعاراته عبر CASCADE، لكنه **لا يحذف** delivery/audit/analytics المرتبطة (لعدم وجود FK)، وقد يزيد orphans؛ هذا خطر قائم خارج نطاق هذه الخطة.
- **`published_events`:** 11 صفًا `notification:delivered` تشير إلى 11 إشعار digest عبر `aggregate_id` النصي؛ يجب اعتبارها حماية إضافية (وليست صفوفًا قابلة للحذف مع الإشعار).
- **`notification_cleanup_policies` / cleanup service:** `CleanupRepository.deleteExpiredRows` ينفّذ `DELETE FROM <entity_table> WHERE created_at < ?` مباشرة بالجدول المحدد من الإعداد، بلا معالجة للتابعين وبلا دفعات وبلا dry-run؛ مناسب فقط كسياسة عامة معطلة، **وليس** أداة مناسبة لتنظيف digest المستهدف.

---

## 5. دورة حياة إشعار digest

المسار الموثق من الكود الحالي (commit `49bb0354` مع إصلاح `1976d80f`):

1. **الجدولة (`backend/src/normal-server.ts`):**
   - `hourly_digest` repeat `every: 3_600_000`.
   - `daily_digest` `pattern: '0 8 * * *'`.
   - `weekly_digest` `pattern: '0 9 * * 1'`.
   - `trigger_digest_processing` repeat `every: 60_000` (رغم تعليق يقول "every 2 minutes").
   - `run_cleanup` يوميًا `0 4 * * *`.
2. **اختيار المستخدمين (`digest-scheduler.service.ts::processDigest`):** يحسب lookback (1h/24h/7d) ثم `digest.repository.listUnreadDigestUsers(since)`؛ الاستعلام الحالي يستبعد `system:digest`:
   `WHERE n.created_at >= ? AND n.is_read = 0 AND (n.event_name IS NULL OR n.event_name <> 'system:digest') GROUP BY n.user_id LIMIT 500`.
   قبل الإصلاح لم يكن شرط الاستبعاد موجودًا، فكان كل digest جديد غير مقروء يُعاد اختياره في الدورة التالية = حلقة تغذية ذاتية.
3. **Enqueue (`processDigest`):** لكل مستخدم مؤهل يُضاف `process_notification_digest`:
   `userId, categorySlug:'system', eventName:'system:digest', windowId:0, count, idempotencyKey`.
   الإصلاح يضيف `digestPeriodKey` و`jobId` حتميًا = `digest-${frequency}-${periodKey}-${userId}`؛ مسار النوافذ `processDueDigests` يضيف `digest-window-${windowId}`.
4. **معالجة العامل (`notification.worker.ts::handleProcessNotificationDigest`):**
   - يتحقق من وجود المستخدم (`recipientExists`).
   - عند وجود `idempotencyKey`: يتحقق `hasExisting(userId,'system:digest','digest_run',key)`؛ إن وُجد يسجل `duplicate_suppressed` ويعود.
   - يحضر قالب `system:digest` (المستخدم الحالي `template_id=53`, `version=1`).
   - ينشئ `notifications` عبر `INSERT ... SELECT ... FROM users WHERE id=?` (إن غاب المستخدم يعود `NULL`) → إشعار unread، `event_name='system:digest'`، `categorySlug='system'`، `related_entity_type/id` عند وجود مفتاح.
   - يسجل `notification_audit_trail` حدث `created` (وعند AB variant يضيف `ab_variant_selected`؛ لا AB tests حالية).
   - ينشئ `notification_delivery` `in_app`, `status='queued'`, `attempts=0`, `max_retries=3` عبر `createDelivery`.
   - يسجل `notification_analytics` `action='digested'`, `channel='in_app'`.
   - إذا كان المستخدم online: يستدعي `deliverToChannel('in_app', ...)` مباشرة، و`InAppProvider.deliver()` يبث `eventBusV2.emit('notification:delivered', ...)` و`notification:unread-count`؛ **لا** يُحدّث حالة `notification_delivery` ولا يسجل lifecycle `delivered` في `notification_audit_trail`.
5. **قراءة/أرشفة/حذف المستخدم:** `markAsRead` / `markAllAsRead` يحدّثان `is_read, read_at`؛ `archive` يحدّث `archived_at`؛ `softDelete` يحدّث `deleted_at`. `findByUser` و`getUnreadCount` يفلتران `deleted_at IS NULL` فقط؛ `archived_at` و`expires_at` **لا** يُستخدمان في قوائم/عدّ unread الحالية. `trackEvent` يسجل `notification_analytics` (مثل `read`) ويستدعي markRead، لكنه لا يكتب `notification_audit_trail` لحدث read.
6. **التنظيف/الاحتفاظ:** لا توجد عملية retention نشطة؛ سياسات `notification_cleanup_policies` معطلة؛ `notification_audit_trail`/`notification_analytics`/`notification_delivery` بلا FK وبلا cascade.
7. **الاعتماد التطبيقي:** واجهة المستخدم وقائمة الإشعارات تعدّ/تعرض الصفوف غير soft-deleted (لذلك 87,643 digest غير مقروء تضخم unread للمستخدمين)؛ لوحة إدارة audit trail تقرأ `notification_audit_trail` مستقلة (`ORDER BY created_at DESC LIMIT 100`)؛ تقارير analytics تقرأ `notification_analytics` مستقلة؛ لا توجد استعلامات تطبيقية تعتمد على وجود صف `notification` مقابل delivery/audit لعرض analytics/audit. حذف `notifications` فقط سيخفض unread/UI لكنه يترك التاريخ في الجداول الجانبية (وهو السلوك المتوافق مع سياسة عدم cascade، مع ظهور orphans).

---

## 6. تصنيف السجلات: مشروعة، مكررة، حلقة، ومجهولة المصدر

### 6.1 ما يمكن تصنيفه بثقة من البيانات الحالية

| الفئة | العدد | الدليل | القرار |
|---|---:|---|---|
| إشعارات غير digest (`event_name` آخر أو NULL) | **868** | 88,514 − 87,646 | **خارج النطاق — محمية تمامًا** |
| Digest حديث بعد الإصلاح/بمفتاح `digest_run` | **0** حاليًا | `related_entity_type/id IS NULL` لجميع الـ87,646؛ لا إنشاء بعد `21:00:05` | **مشروع مستقبلًا — محمي دائمًا**؛ أي صف keyed يُستبعد من أي تنظيف |
| Digest مقروء | **3** | `is_read=1` | **محمي** (تفاعل مستخدم/دليل قراءة) |
| Digest مرتبط بـ outbox `notification:delivered` | **11 إشعارًا** (11 حدث outbox، مستخدمان، 2026-11-02→2026-12-13) | ربط `published_events.aggregate_type='notification'` و`aggregate_id=CAST(notifications.id AS CHAR)` | **محمي** (قد يمثل محاولة/حدث تسليم in-app فعلية) |
| Digest بلا tenant | 87,646 كلها `organization_id/branch_id/sender_id IS NULL` | استعلام تجميعي | لا يوجد تسريب tenant؛ يظل شرط الحماية إلزاميًا |
| Digests في نافذة `2026-11-01 00:00:00`–`2026-12-15 21:00:05` | 87,646 | كل الصفوف؛ 0 خارجها | مرشح تقني فقط بعد استبعاد المحميين أعلاه = **87,632** (87,646 − 14 = 3 read + 11 outbox، بلا تقاطع) — **غير مفوض** |
| `notification_delivery` digest | 87,646 | `in_app/queued/attempts=0`؛ ربط كامل 1:1؛ 0 orphan digest | **محمي افتراضيًا**؛ ليست محاولات معلقة نشطة |
| `notification_audit_trail` digest | 87,646 | كلها `created`؛ 0 missing | **يُحتفظ به** (تاريخ تدقيق) |
| `notification_analytics` digest | 87,649 | 87,646 digested + 3 read | **يُحتفظ به** |
| `published_events` digest refs | 11 | `notification:delivered` | **يُحتفظ به** |
| سياسات cleanup | 7 | كلها معطلة؛ 0 حذف | **محمية كإعداد**؛ لا تُفعّل ضمن هذه الخطة |

### 6.2 التكرار (Duplicates)

- **3,903** زوج (مستخدم، ساعة) يحتوي **صفين** digest (7,806 صفًا)، فقط عند `08:00` (3,348 زوجًا) و`09:00` (555 زوجًا).
- **3,590** زوج (مستخدم، يوم) متعدد (حتى 26/يوم) — وهذا طبيعي لحلقة hourly.
- **لا يمكن تحديد أي النسختين «مشروعة» وأيها «مكررة»** لأن صفوف ما قبل الإصلاح لا تحمل `related_entity_type/id` أو jobId أو run timestamp مستقل. لذلك لا يُعتمد التكرار كأساس لحذف انتقائي.

### 6.3 السجلات مجهولة المصدر (Unknown-origin)

- **جميع الـ87,646 إشعار digest التاريخية:** النمط الزمني والكمي يطابق حلقة التغذية الذاتية بدرجة عالية جدًا (1051 دفعة، 108 مستخدمين، 108/ساعة، 216 عند 08:00، لا `notification_digest_windows`، لا keyed rows)، لكن **الأصل الفردي لكل صف غير قابل للإثبات** من البيانات المخزنة. تُصنف **unknown-origin / protected** افتراضيًا؛ عدم القدرة على الإثبات يمنع الحذف دون قبول مخاطرة صريح من المالك.
- **162 orphan delivery + 162 orphan analytics + 528 orphan audit:** تعود إلى `notification_id` واحد مفقود و82 مستخدمًا؛ أصلها غير معروف (خارج نطاق digest الحالي) → **محمية/مراجعة منفصلة**.
- **11 إشعار digest مرتبطة بـ outbox:** قد تكون جزءًا من الحلقة لكن لها أثر outbox فعلي؛ **محمية**.

---

## 7. تحليل حالات التسليم (Delivery-state Analysis)

| الحالة | digest | غير digest/Orphans | الدلالة |
|---|---:|---:|---|
| `queued` | 87,646 (`attempts=0`) | 6 | digest queued ليست pending queue حقيقية؛ لم يسجل worker أي processing/sent/delivered؛ لا worker يستهلكها |
| `processing` | 0 | 0 | — |
| `sent` | 0 | 0 | — |
| `delivered` | 0 | 820 (منها 162 orphan) | لا يوجد أي digest delivery بحالة delivered |
| `failed` | 0 | 0 | — |
| `dead_letter` | 0 | 0 | DLQ فارغ |
| orphan | 0 | 162 (in_app/delivered) | تابع قديم غير قابل للربط بإشعار حالي؛ لا يُحذف ضمن الخطة |

- **هل سجلات digest delivery دليل على محاولة تسليم؟** لا تُظهر أي محاولة (`attempts=0`, `processing_at/sent_at/delivered_at IS NULL`، 0 audit `queued/processing/delivered`). الحدث الوحيد المحتمل هو `published_events` (11 `notification:delivered`) عند online. لذلك هي **سجلات إنشاء دفتري** وليست دليل إرسال خارجي مكتمل.
- **هل يمكن حذفها دون فقدان دليل؟** نظريًا هي ليست دليل محاولة، لكنها جزء من التاريخ المرتبط بالإشعار وتخضع لسياسة الروابط التاريخية بلا cascade؛ القرار الافتراضي: **الاحتفاظ بها**، وأي حذف لها يحتاج قرار retention/owner منفصل وليس جزءًا من حذف `notifications` تلقائيًا.

---

## 8. التدقيق والاحتفاظ (Audit & Retention Implications)

1. **بنية التدقيق مُفهمة ومقاسة مباشرة، لكن متطلب الاحتفاظ القانوني/السياسي غير محسوم:**
   - `notification_audit_trail`: **87,646** صف digest (كلها `created`)؛ 90,154 إجمالًا. لا يوجد FK؛ الحذف الفيزيائي للإشعارات لا يحذفها تلقائيًا؛ وهي سجل دورة حياة تاريخي مهم.
   - `audit_logs` العام: 996 صفًا، **0** مرتبط بإشعار/digest؛ لا اعتماد مباشر. تبقى سجلات تدقيق عامة أخرى غير ذات صلة.
   - `notification_analytics`: 87,649 صف digest؛ تُستخدم في تقارير analytics وتُظهر أثر الحلقة (QPF-04).
   - `published_events`: 11 إشارة digest؛ outbox غير مُستمع عليه حاليًا لـ digest (`processed_events` digest=0)، لكنه سجل أحداث يجب عدم حذفه ضمن تنظيف الإشعارات.
   - `notification_dead_letter_queue` = 0، `notification_digest_windows` = 0، `notification_ab_results` = 0.
2. **سياسة الاحتفاظ الحالية غير مفعّلة:** كل policies معطلة؛ لا retention نشط للـ audit/analytics/delivery.
3. **الخلاصة:** سواء اختير A أو B أو C، **يجب الاحتفاظ بـ `notification_audit_trail` كاملًا افتراضيًا**، وعدم اعتباره disposable. إن رغب المالك في تقليص الجداول التاريخية (delivery/analytics/audit)، فيلزم قرار retention/امتثال منفصل مع خطة أرشفة/تصدير وتحقق قبل أي حذف. **حتى الآن لا يوجد تفويض أو سياسة مكتملة تسمح بحذف سجل التدقيق.**

---

## 9. مقارنة البدائل A / B / C

| المعيار | A — الاحتفاظ الكامل بكل السجلات | B — الأرشفة المنطقية | C — التنظيف الفيزيائي المتحكم به |
|---|---|---|---|
| **الوصف** | لا حذف ولا تعديل؛ إبقاء 87,646 digest + كل التابعين | إخفاء/أرشفة digest القديم باستخدام حقول موجودة (`deleted_at` أو `archived_at`/`expires_at` غير المستخدمة فعليًا في القوائم) | حذف فيزيائي محتمل لصفوف `notifications` المستهدفة فقط ضمن دفعات |
| **الفوائد** | صفر مخاطرة بيانات؛ يحفظ كل الأدلة والتدقيق؛ القرار قابل للتأجيل | قد يخفض unread/UI spam ويخفي السجل عن المستخدم مع إبقاء الصفوف والتدقيق | يقلل عدد الصفوف المنطقي في `notifications` (≈87.6k) وقد يحسن استعلامات/إزعاج UI |
| **المخاطر** | يستمر إزعاج unread/UI (87,643 unread) وحجم الجداول؛ QPF-03/04 تبقى | UPDATE على 87k صف؛ تغيير سلوك المستخدم/السجل؛ `archived_at` لا يخفي فعليًا حسب الكود الحالي؛ يتطلب manifest للتراجع؛ لا يحرر مساحة | **مخاطر عالية:** أصل غير مثبت، فقدان سجل تاريخي/تدقيق محتمل، عدم وجود restore مُختبر، orphan متزايد، ضغط DB، عدم رجوع بعد commit دون restore |
| **سلامة البيانات** | كاملة | متوسطة (الحقول تبقى؛ لكن `deleted_at` قد يتعارض مع حذف المستخدم) | تتطلب تحققًا صارمًا؛ لا cascade؛ الحذف الفيزيائي غير قابل للرجوع دون restore |
| **التدقيق/الامتثال** | الأفضل: يحفظ 87,646 audit + analytics + delivery + outbox | جيد: يبقي كل التدقيق/التابعين ما لم تحذف صفوفًا؛ لكن يُخفي إشعارات عن المستخدم | يجب أن يبقي `notification_audit_trail` و`analytics` و`delivery` و`published_events`؛ حذفها غير موصى به ويحتاج موافقة منفصلة؛ يترك orphans مقصودة |
| **توافق التطبيق** | كامل | متوافق مع الاستعلامات الحالية التي تفلتر `deleted_at IS NULL`؛ لا يغير UI code؛ لكنه يخفي السجل من المستخدم | حذف `notifications` يخفض unread/list؛ audit/analytics/admin مستقل؛ تقارير join مع delivery ستتجاهل digest المحذوفة؛ QPF-03/04 لا تُحل |
| **تعقيد التشغيل** | صفر | متوسط: manifests + batches + idempotency + rollback | مرتفع: تحقق/موافقة/لقطات/backup/restore/dry-run/monitoring/توقف |
| **أثر التخزين** | بلا تغيير (~86.4 MB مخصصة للجداول الأربعة) | بلا تغيير تقريبًا؛ الصفوف تبقى | لا يحرر مساحة OS تلقائيًا (InnoDB free pages)؛ يقلل الصفوف المنطقية فقط؛ يحتاج rebuild (DDL) لاستعادة المساحة |
| **القابلية للعكس** | N/A | قابلة للعكس نظريًا بإعادة `deleted_at=NULL` من manifest، لكن قد تتعارض مع تغييرات مستخدم لاحقة | **غير قابلة للعكس** بدون restore/PITR مُثبت؛ rollback على مستوى الدفعة غير الملتزمة فقط |
| **المدة التقديرية** | 0 | ~5–15 دقيقة لـ ~87.6k تحديث على دفعات (غير مقاسة) | ~10–30 دقيقة لـ ~88 دفعة×1000 أو 176×500 + تحقق (غير مقاسة؛ دون وقت backup/restore) |
| **الموافقات المطلوبة** | قرار مالك باعتماد الإبقاء (لا كتابة) | تفويض كتابة صريح + backup/تحقق + موافقة على تغيير حالة المستخدم + حدود وstop conditions | تفويض كتابة صريح + قبول مخاطرة provenance + قرار audit retention + backup/restore drill ناجح + DBA/security/owner + نافذة + دفعات |

### 9.1 تقييم تفصيلي موجز

- **A — Retain All:** آمن فورًا؛ لا يحتاج كتابة؛ يحافظ على BRF-01 مفتوحة بانتظار قرار الخطة، لكن الخطة نفسها يمكن أن تكون «خطة معالجة المخلفات» المعتمدة إذا وافق المالك على الإبقاء الكامل. يظل أثر UX (unread spam) قائمًا؛ يمكن لاحقًا معالجته ببديل B أو تحسينات UI منفصلة.
- **B — Logical Archival:** لا يوجد مخطط أرشفة مخصص (لا جدول archive/classification). `deleted_at` هو الخيار الوحيد الذي يخفي فعليًا من قوائم/unread الحالية؛ أما `archived_at`/`expires_at` فلا تستخدمهما استعلامات `findByUser`/`getUnreadCount`. B يتطلب كتابة (UPDATE) وتفويضًا منفصلًا ولا يقلل التخزين؛ كما أن `deleted_at` يحمل دلالة «حذف المستخدم» أكثر من «أرشفة نظام». لا يوجد cleanup job مخصص للأرشفة.
- **C — Controlled Physical Cleanup:** تقنيًا يمكن تصميم حذف دقيق لصفوف `notifications` فقط بعد تحديد IDs وحمايات، لكن **لا يمكن تبريره الآن** بسبب: (1) عدم إثبات أصل 87,646 صفًا فرديًا؛ (2) عدم وجود سياسة احتفاظ/تدقيق معتمدة؛ (3) عدم وجود restore drill للنسخ الحالية؛ (4) أثر orphan/التقارير؛ (5) عدم إمكانية استرجاع المساحة دون DDL. كما أن الحلقة متوقفة بالفعل (0 نمو جديد)، فلا توجد ضرورة تشغيلية عاجلة للمخاطرة.

---

## 10. النهج الموصى به والأسباب

### التوصية: **البديل A — الإبقاء الكامل على جميع السجلات (Retain All) الآن**

الأسباب:
1. **الأصل الفردي غير مثبت:** 87,646 صفًا pre-fix بلا مفتاح idempotency/run correlation؛ تصنيفها كـ loop-generated بالكامل يحتاج قبول مخاطرة صريح من المالك، وهو غير ممنوح.
2. **التدقيق غير محسوم:** 87,646 سجل `notification_audit_trail` جزء من تاريخ دورة الحياة؛ لا توجد سياسة retention معتمدة؛ حذفها/المساس بها يخالف مبدأ حفظ سجلات التدقيق.
3. **الاسترداد غير مُثبت:** النسخ المشفرة الحالية سليمة hash لكن restore لم يُختبر؛ الحذف الفيزيائي غير قابل للعكس دون restore/PITR موثوق.
4. **لا نمو مستمر:** الإصلاح أوقف الحلقة؛ القياس الحالي ثابت منذ `21:00:05Z`؛ لا حاجة ملحة لمخاطرة بيانات.
5. **صفر تكلفة/مخاطرة:** A لا يتطلب أي كتابة أو migrations أو تغيير تطبيق.

### خيار مستقبلي إن رغب المالك في تقليل إزعاج المستخدم دون حذف فيزيائي
يمكن لاحقًا دراسة **B** (إخفاء digest التاريخي غير المقروء باستخدام `deleted_at` مع manifest كامل) **فقط** بعد تفويض كتابة صريح منفصل، وبعد التحقق من backup/restore ومراجعة أثر UX/الaudit؛ ولا يُفهم من هذه التوصية أي تفويض حالي لـ B.
**C لا يُوصى به الآن**، ولا يصبح خيارًا قابلًا للتنفيذ إلا بعد استيفاء جميع شروط القسم 11+13+15+17.

---

## 11. قواعد الأهلية والحماية الدقيقة المقترحة

> **PROPOSED — NOT EXECUTED — تعريفات مستقبلية فقط؛ لا يُنفذ الآن.** القيم الحالية للقياس فقط؛ أي تنفيذ مستقبلي يتطلب إعادة قياس ولقطة جديدة وموافقة.

### 11.1 النافذة الزمنية UTC الثابتة
- بداية النافذة: `2026-11-01 00:00:00 UTC` (أقدم صف فعلي `2026-11-01 08:00:00`).
- نهاية النافذة العليا الصارمة: `2026-12-15 21:00:05 UTC` (آخر إنشاء digest تاريخي؛ وقبل نشر الإصلاح `2026-12-15T21:30:18Z`). أي صف `created_at >` هذا الحد **محمي**.

### 11.2 أهلية المرشحين (إن وافق المالك لاحقًا على تصنيف النافذة)
فقط صفوف `notifications` التي تحقق **كل** ما يلي:
1. `event_name = 'system:digest'` (مطابقة تامة).
2. `created_at >= '2026-11-01 00:00:00'` و`created_at <= '2026-12-15 21:00:05'`.
3. `related_entity_type IS NULL AND related_entity_id IS NULL` (استبعاد أي digest keyed/legitimate).
4. `is_read = 0` (واستبعاد أي `read_at IS NOT NULL`).
5. `deleted_at IS NULL AND archived_at IS NULL AND expires_at IS NULL`.
6. `organization_id IS NULL AND branch_id IS NULL AND sender_id IS NULL` (عزل tenant/platform rows فقط).
7. `NOT EXISTS` في `published_events` حيث `aggregate_type='notification'` و`aggregate_id = CAST(notifications.id AS CHAR)`.
8. `NOT EXISTS` في أي جدول حماية آخر يُضاف مستقبلًا (ab_results/queue/…).

**العدد التقني الحالي لهذا المرشح (قياس فقط):** **87,632** صفًا (87,646 − 3 read − 11 outbox-ref، بلا تقاطع). **هذا الرقم ليس تفويضًا ولا خطة تنفيذ.**

### 11.3 قواعد الحماية الصريحة (Protected — Never Delete)
- جميع `notifications` غير digest أو `event_name IS NULL` (**868** حاليًا).
- أي digest `related_entity_type` أو `related_entity_id` غير NULL (keyed/post-fix) — **0 حاليًا** ومحمي دائمًا.
- أي digest أُنشئ بعد `2026-12-15 21:00:05` — **0 حاليًا** ومحمي دائمًا.
- Digest المقروء (**3**) وأي `read_at IS NOT NULL`، وأي archived/deleted/expired، وأي صف له org/branch/sender non-null.
- Digest المرتبط بـ `published_events` (**11** إشعارًا) أو أي جدول/تدفق آخر.
- جميع سجلات `notification_audit_trail` (**90,154**) و`notification_analytics` (**88,477**) و`notification_delivery` (**88,472**) و`published_events` (**7,062**) و`audit_logs` (**996**) — تُحفظ افتراضيًا؛ لا تُحذف ضمن هذه الخطة.
- جميع orphans (**162 delivery + 162 analytics + 528 audit**) — محمية ومراجعة منفصلة؛ لا تدخل في تحديد digest المستهدف.
- جميع `notification_templates`/`notification_categories`/`notification_cleanup_policies`/إعدادات النظام، وجميع بيانات المستخدمين/المستأجرين/الأعمال.
- أي صف لا يمكن إثبات انتمائه لنافذة/معايير محددة = **محمي**.

### 11.4 عزل المستأجرين (Tenant Isolation)
- لا توجد digest rows مرتبطة بـ organisation/branch/sender (0/0/0)؛ الشرط (6) يضمن عدم شمول أي صف tenant في أي تنفيذ مستقبلي.
- أي صف tenant non-null يُعتبر خارج النطاق ويُحمى، ويُبلّغ عنه كشذوذ ويتوقف التنفيذ.

### 11.5 استعلام قياس/جفاف توضيحي (SELECT فقط — غير منفذ)
```sql
-- PROPOSED — NOT EXECUTED — read-only eligibility recheck for a future approved phase only.
-- Run only against an enforced read-only session before any future write approval.
SELECT COUNT(*) AS digest_candidate_count
FROM notifications n
WHERE n.event_name = 'system:digest'
  AND n.created_at >= '2026-11-01 00:00:00'
  AND n.created_at <= '2026-12-15 21:00:05'
  AND n.related_entity_type IS NULL
  AND n.related_entity_id IS NULL
  AND n.is_read = 0
  AND n.read_at IS NULL
  AND n.deleted_at IS NULL
  AND n.archived_at IS NULL
  AND n.expires_at IS NULL
  AND n.organization_id IS NULL
  AND n.branch_id IS NULL
  AND n.sender_id IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM published_events p
    WHERE p.aggregate_type = 'notification'
      AND p.aggregate_id = CAST(n.id AS CHAR)
  );
```
> ملاحظة: القياس الفعلي أعطى **87,632** وفق نفس الشروط مع `is_read=0`؛ يجب إضافة `read_at IS NULL` في إعادة التقييم المستقبلية والتأكد من عدم تغيّر العدد.

---

## 12. تصميم الدفعات والـIdempotency المقترح (لا يُنفذ الآن)

> **PROPOSED — NOT EXECUTED — FUTURE AUTHORIZED PHASE ONLY.** هذا تصميم مرجعي إن وافق المالك مستقبلًا على C؛ لا يحتوي سكربت تنفيذ جاهزًا ولا يُشغّل على الإنتاج.

### 12.1 لقطة ما قبل التنفيذ والـmanifest الخارجي
- إعادة قياس read-only في وقت قريب من التنفيذ، والتحقق من تطابق الحالة (commit، 0 جديد، counts).
- إنشاء **manifest خارجي** (ملف مشفر/مقيد الصلاحيات على مسار يديره المالك، وليس جدول DB) يحتوي فقط على `notification.id` المؤهلة (بدون أي PII/عناوين/محتوى)، مرتبة تصاعديًا، مع SHA-256 للملف، والعدد الكلي، وتوزيع الحماية (3 read، 11 outbox، 868 non-digest، إلخ). لا يُنشأ الآن.
- حفظ نسخة manifest ثانية للتحقق؛ اعتماد المالك للـmanifest وعدد الصفوف قبل أي كتابة.

### 12.2 تقسيم الدفعات والتنفيذ الذري
- حجم دفعة مقترح: **500** صف (يمكن 1,000 بعد موافقة DBA؛ 500 أكثر تحفظًا).
- ترتيب keyset تصاعدي حسب `notifications.id` مع تقدم `last_id`؛ لا استخدام `OFFSET` ولا temp tables.
- لكل دفعة، في **Transaction واحدة** (في مرحلة مستقبلية مفوضة فقط):
  1. `SELECT id FROM notifications ... WHERE id > :last_id AND id IN (manifest IDs) AND <شروط الأهلية الكاملة> ORDER BY id LIMIT :batch` مع قفل الصفوف (`FOR UPDATE`) لحماية التزامن.
  2. التحقق: العدد المختار = العدد المتوقع من manifest؛ كل ID في manifest؛ لا يوجد protected row؛ لا تغيّر على children/outbox.
  3. حذف **صفوف `notifications` المستهدفة فقط** باستخدام قائمة PK محصورة مع إعادة تطبيق شروط الحماية (أو حذف دقيق `WHERE id IN (...)` بعد التحقق). لا حذف لأي جدول آخر. (**Illustrative only — PROPOSED — NOT EXECUTED**؛ لا يُشغّل تلقائيًا.)
  4. التحقق من `affectedRows = locked_count`؛ عند أي اختلاف → `ROLLBACK` والتحقق من السبب.
  5. `COMMIT` لدفعة واحدة فقط.
  6. كتابة سجل خارجي append-only للدفعة (batch_seq, first_id, last_id, count, manifest_sha256, start/end UTC, status, error=null)؛ **لا** يُنشأ monitoring record في DB؛ لا يُعدّل audit trail.
  7. انتظار قصير 1–2 ثانية ومراقبة latency/lock waits/CPU/connections؛ التوقف عند بلوغ أي شرط توقف.

### 12.3 الـIdempotency والاستئناف
- مفتاح الدفعة = `SHA-256("BRF01-BACKLOG|" + manifest_sha256 + "|" + batch_seq + "|" + first_id + ":" + last_id)`؛ يُسجل في السجل الخارجي.
- إعادة التشغيل: تقرأ آخر `last_id` مُلتزم من السجل الخارجي؛ تبدأ من `id > last_id`؛ الصفوف المحذوفة لا تعود مؤهلة تلقائيًا؛ الـmanifest يظل المرجع؛ إعادة تشغيل نفس الدفعة لا تحذف غير الموجودة، والتحقق يمنع تكرار/الخلط.
- الفشل الجزئي داخل دفعة: transaction rollback كامل للدفعة؛ لا commit جزئي؛ السجل الخارجي لا يسجل الدفعة كـ completed إلا بعد commit + تحقق.
- أي عدم تطابق (manifest، عدد، protected row، error DB، timeout) = **إيقاف (STOP)** ومراجعة بشرية؛ لا متابعة عمياء.

### 12.4 حماية التزامن والعمال
- حدّث/أوقف أي كتابة تنافسية على النطاق فقط بموافقة مالك صريحة (وإن أمكن نافذة صيانة قصيرة). العمال الحاليون لا يُنتجون digest بفضل الإصلاح؛ مع ذلك يجب:
  - التحقق قبل التنفيذ من عدم وجود legacy queued jobs تشير إلى digest قديم (فحص read-only للـqueue/outbox ضمن تفويض منفصل؛ لا تغيير Redis).
  - `FOR UPDATE` على الصفوف المختارة داخل transaction؛ إعادة التحقق من `is_read/deleted_at/archived_at/expires_at/outbox refs` قبل الحذف؛ إذا تغيّر صف (مثلاً قرأه المستخدم) → يُستبعد من الدفعة ويُسجل كـ skipped-protected (لا يُحذف).
  - الحفاظ على `notification_cleanup_policies.is_enabled=0` طوال التنفيذ؛ التحقق من ذلك قبل كل دفعة.
- **تخفيف الضغط على MySQL:** دفعات صغيرة، معاملات قصيرة، فواصل زمنية، نافذة ازدحام منخفضة، مراقبة slow/lock/CPU/IO/connections، عدم استدعاء Redis أو أي endpoint كتابة، عدم لمس التطبيق.
- **عزل المستأجر:** تنفيذ فقط على صفوف `organization_id/branch_id/sender_id IS NULL`؛ أي صف غير ذلك يوقف الدفعة.

### 12.5 تقدير المدة
- 87,632 صفًا / 500 = **176 دفعة**؛ بافتراض ~1–2 ثانية لكل دفعة + معاملات قصيرة ≈ **5–15 دقيقة** تقريبًا للبيانات فقط؛ مع التحقق والـmanifest والمراقبة قد تصل النافذة إلى **20–30 دقيقة**. هذا تقدير نظري **غير مقاس** ولا يشمل backup/restore drill.

---

## 13. تصميم التراجع والاسترداد

### 13.1 أدلة النسخ الاحتياطي الحالية (قراءة فقط)
- داخل حاوية backend في `/app/backups`:
  - `courtzon_2026-12-14T20-03-18-584Z_485cdd.sql.gz.enc2` (3,494,784 bytes) + sidecar SHA-256؛ `sha256sum -c` **OK**.
  - `courtzon_2026-12-15T00-00-00-157Z_d432d1.sql.gz.enc2` (3,696,277 bytes) + sidecar SHA-256؛ `sha256sum -c` **OK**.
  - مجلد `.courtzon-backup-lock` موجود؛ `migration.log` موجود (غير متعلق).
- MySQL: `log_bin=ON`, `binlog_format=ROW`, `gtid_mode=OFF`, `binlog_expire_logs_seconds=2592000` (~30 day)؛ `SHOW BINARY LOGS` يعرض ملفات binlog عديدة (بعضها `Encrypted=No`)؛ PITR يتطلب إجراءات restore/point-in-time معقدة وغير مُختبرة هنا.
- **لم تُنشأ/تُعدّل/تُحذف أي نسخة احتياطية.**

### 13.2 قابلية التراجع لكل بديل
- **A:** لا تغيير؛ لا حاجة لتراجع.
- **B:** نظريًا يمكن إعادة `deleted_at=NULL` للصفوف المدرجة في manifest، لكن ذلك قد يتعارض مع إجراءات مستخدم/حذف لاحقة، ولن يعيد أي حالة audit (لم تتغير أصلًا)؛ يحتاج manifest موثوق. لا يُوصى به افتراضيًا.
- **C:** الحذف الفيزيائي **غير قابل للعكس** دون استرجاع نسخة/PITR؛ الـtransaction يحمي الدفعة الجارية (rollback للدفعة غير الملتزمة) لكن الدفعات الملتزمة لا تُستعاد إلا من backup/PITR. **النسخ الحالية لم يُجرَ لها restore drill**؛ سابقة 2026-10-04 في الوثائق لا تُعد دليلًا على النسخ الحالية. كما أن النسخ مشفرة بمفتاح يجب أن يكون متاحًا ومُدارًا بأمان (لا نتحقق/نكشف المفتاح هنا).
- **استنتاج المخاطرة:** أي حذف فيزيائي = مخاطرة عالية غير قابلة للعكس عمليًا حتى يُثبت مسار restore/PITR؛ القرار النهائي للمالك مع خطة تحقق مسبقة. **لا يُصرح بأي حذف أو restore الآن.**

---

## 14. المخاطر التشغيلية وشروط التوقف (Operational Risks & Stop Conditions)

### مخاطر رئيسية
1. **تصنيف خاطئ للأصل:** حذف digest مشروع/مرتبط بـ outbox (11) أو قرأه مستخدم (3) أو digest مستقبلي keyed.
2. **فقدان/المساس بالتدقيق:** 87,646 سجل audit trail جزء من تاريخ دورة الحياة؛ حذفه أو فشل backup/restore يفقد دليلًا لا يمكن تعويضه.
3. **orphans وتقارير:** حذف `notifications` فقط يترك 87.6k orphans في delivery/audit/analytics وفق التصميم الحالي؛ قد يخفي تقارير join وقد يربك عدّادات admin/QPF-03/04.
4. **أداء MySQL:** حذف 87.6k صفًا وعمليات commit/فهارس قد يسبب lock contention/IO؛ `notification_audit_trail`/`analytics` بلا فهرس `created_at` (QPF-03/04) إذا توسع التنظيف لاحقًا.
5. **عدم رجوع:** لا restore مُختبر؛ PITR غير ممارَس؛ binlogs قد تنتهي/تفقد؛ النسخ مشفرة.
6. **تزامن:** مستخدم يقرأ/يحذف/يؤرشف؛ legacy queued jobs أو outbox replay؛ سياسات cleanup قد تُفعّل بالخطأ.
7. **أثر UI/منتج:** حذف/إخفاء 87.6k digest يغير unread من 88,501 إلى ما يقارب 858 unread (إذا حُذف 87,643) وأرشيف المستخدمين؛ يجب إبلاغ المالك/المنتج.
8. **حالة BRF-01:** حتى تنفيذ الخطة المعتمدة لا يجوز تغيير الحالة الرسمية أو نسب الإنجاز.

### شروط التوقف الإلزامية (STOP — أي واحد يوقف التنفيذ فورًا ويراجع)
- أي انحراف بين القياس/الـmanifest المعتمد والأعداد الحالية (خصوصًا أي صف digest جديد، أو أي `related_entity_type/id` غير NULL، أو أي صف protected في الدفعة).
- ظهر أي إشعار digest جديد أو أي نشاط من scheduler بعد النافذة المعتمدة.
- فشل التحقق من backup أو عدم تطابق hash أو عدم توفر restore/PITR مُختبر/معتمد.
- أي تغيير في politices التنظيف (`is_enabled` != 0) أو أي migration/DDL/deploy غير متوقع.
- أي خطأ DB (deadlock/timeout/lock wait مرتفع)، أو فشل `affectedRows`، أو اختلافعدد التابعين/outbox، أو تغير orphan counts بشكل غير متوقع.
- أي أثر على مستخدم/tenant أو صف غير مستهدف، أو تدهور صحة التطبيق/health.
- أي شك في أصل البيانات أو أي استفسار audit/compliance غير محسوم.
- انتهاء/سحب موافقة المالك أو تغيّر commit المنشور.

---

## 15. فحوصات ما قبل التنفيذ (Pre-execution Checks) — لأي مرحلة مستقبلية مفوضة فقط

- [ ] موافقة مالك صريحة مكتوبة على البديل (A/B/C) والنطاق والعدد والحدود الزمنية.
- [ ] إعادة قياس read-only مستقلة وتأكيد الأعداد: digest 87,646 (أو الفرق المفسر)، unread 87,643، read 3، keyed 0، outbox refs 11، orphans 162/162/528، audit 90,154، analytics 88,477، delivery 88,472، outbox 7,062.
- [ ] تأكيد commit الحالي `49bb03544fb6f8dc95284e91c5c3004b06827072` (أو المعتمد) وعدم وجود digest جديد بعد `2026-12-15 21:00:05Z`.
- [ ] تأكيد بنية المخطط (FKs، عدم triggers على notification tables، لا تغيير في schema/cleanup policies).
- [ ] تأكيد state `notification_cleanup_policies` جميعها `is_enabled=0`.
- [ ] التحقق من backup artifact hash + إنشاء/اعتماد نسخة احتياطية جديدة موثوقة و`restore drill` ناجح في بيئة معزولة معتمدة (لا يُنفذ الآن).
- [ ] اعتماد خطة PITR/restore وموافقة المالك على قبول المخاطرة إن كان الحذف الفيزيائي نهائيًا في حال فشل restore.
- [ ] تحديد سياسة retention لـ audit/analytics/delivery/outbox (الافتراضي: إبقاء الكل).
- [ ] إنشاء manifest خارجي معتمد (IDs فقط) + SHA-256 + عدد الصفوف + مراجعة ثانية مستقلة.
- [ ] التحقق من عدم وجود legacy queued digest jobs/outbox non-processed (فحص read-only ضمن تفويض منفصل، دون تعديل Redis).
- [ ] تحديد نافذة صيانة/تخفيف ضغط، حجم دفعة 500، فاصل زمني، حساب DB بأقل صلاحيات (SELECT/DELETE محدود على الجداول المستهدفة فقط) وموافقة DBA/الأمن.
- [ ] تحديد مسار السجل الخارجي append-only وعدم إنشاء monitoring records في DB.
- [ ] تحديث BRF-01/التوثيق وفق بوابة الحوكمة فقط بعد نجاح التنفيذ والتحقق (لا يتم الآن).

---

## 16. فحوصات ما بعد التنفيذ (Post-execution Checks)

- [ ] `digest_candidate_count = 0` (أو المتبقي المحمي المعلن فقط = 14 صفًا: 3 read + 11 outbox-ref، إن اعتمدها المالك كحماية).
- [ ] `system:digest` المتبقي = 0 للمستهدفين + 14 المحميين (بحسب قرار المالك)؛ العدد الإجمالي تغيّر بمقدار المدى المحذوف فقط.
- [ ] `notifications` غير digest = 868 كما هي؛ لا تغيّر في user/tenant/notifications الأخرى.
- [ ] `notification_audit_trail` = 90,154 كما هو (أو الفرق المعلن فقط إن اعتمد المالك retention منفصل؛ الافتراضي: لا تغيير).
- [ ] `notification_analytics` = 88,477 كما هو؛ `notification_delivery` = 88,472 كما هو؛ `published_events` = 7,062 كما هو؛ `audit_logs` = 996 كما هو؛ orphans = 162/162/528 كما هي.
- [ ] لا إشعارات `system:digest` جديدة؛ آخر created لم يتغير؛ cleanup policies ما زالت معطلة.
- [ ] health endpoints (`/health`, `/health/ready`, `/health/database`, `/health/version`, public `/`) 200؛ لا أخطاء تطبيق/worker؛ لا تغيير Redis/queue.
- [ ] سجل التنفيذ الخارجي مكتمل (كل batch: count/hash/timestamps/status)؛ تحقق مستقل ثانٍ من SELECT aggregates.
- [ ] تقرير نهائي منفصل للمالك؛ تحديث BRF-01 والـprogress وفق الحوكمة فقط بعد الموافقة والتحقق.

---

## 17. الموافقات المطلوبة (Required Approvals)

| الموافقة | مطلوب | الحالة |
|---|---|---|
| قرار المالك على البديل (A / B / C) | صريح ومكتوب؛ A هو الموصى به الآن | **APPROVED — Alternative A — Retain All (2026-12-16)** |
| قبول تصنيف نافذة pre-fix كـ loop-generated (إن اختير C) | مطلوب لأن الأصل الفردي غير مثبت | **غير ممنوح / غير مطلوب لـ A** |
| قرار retention لـ audit/analytics/delivery/outbox | مطلوب لأي حذف للتابعين؛ الافتراضي إبقاء الكل | **معتمد ضمن A: الاحتفاظ بالجميع — لا حذف/أرشفة/تعديل** |
| التحقق من backup/restore/PITR | مطلوب قبل أي حذف فيزيائي؛ لا يُنفذ في هذه المهمة | **غير مطلوب لـ A؛ restore drill لم يُثبت** |
| موافقة DBA/الأمن على نافذة/دفعات/حساب أقل صلاحيات | مطلوب لأي كتابة مستقبلية | **غير ممنوح / غير مطلوب لـ A** |
| تفويض كتابة منفصل (لا يُفهم ضمنيًا من موافقة الخطة) | مطلوب قبل أي INSERT/UPDATE/DELETE | **غير ممنوح — A لا يتضمن أي كتابة** |
| تحديث حالة BRF-01/التقارير الرسمية | بعد التنفيذ/التحقق فقط وبحسب الحوكمة | **مُحدَّث: BRF-01 RESOLVED/CLOSED — 2026-12-16 (§21)** |

---

## 18. إقرار عدم تنفيذ أي معالجة (Explicit No-Remediation Statement)

- **لم يُنفَّذ أي تنظيف أو حذف أو تعديل** لأي سجل من `notifications` أو `notification_delivery` أو `notification_audit_trail` أو `notification_analytics` أو `published_events` أو `audit_logs` أو أي جدول آخر.
- **صفر كتابة على قاعدة البيانات:** لا INSERT/UPDATE/DELETE/REPLACE/TRUNCATE/DDL/migration/seed/temp table/stored procedure؛ كل الجلسات `TRANSACTION READ ONLY` و`@@transaction_read_only=1`.
- **صفر تغييرات Redis/طوابير:** لا enqueue/replay/retry/delete/pause/drain/restart/FLUSH أو تعديل outbox، ولا تشغيل يدوي للـdigest.
- **صفر عمليات دفع/Paymob/refund** أو تغيير أسرار/بيئات.
- **صفر إعادة بناء/إعادة تشغيل/نشر Docker**؛ الحاويات الأربع بقيت healthy على commit `49bb0354` / Coolify `1551` وقت التحقق `2026-12-15T23:29:58Z`.
- **لم تُنشأ/تُعدّل/تُحذف backups**؛ فقط قراءة القائمة والتحقق من sidecars.
- **لم تُعدّل حالة BRF-01 أو شدتها أو قبول Phase 8 أو نسب الإنجاز**؛ BRF-01 كانت **PARTIALLY VERIFIED / OPEN — High** في تاريخ مهمة الموافقة (أُغلقت رسميًا لاحقًا 2026-12-16 — §21).
- المستند الوحيد الذي أُنشئ في المستودع هو هذا التقرير؛ لم تُجرَ أي commit أو push ولم يُنشر شيء.
- **تحديث توثيق موافقة المالك (2026-12-16):** اقتصر على تحديث المستندات فقط (هذا التقرير + سجلات progress/TD/OI)؛ لم تُجرَ أي قاعدة بيانات أو Redis أو Docker أو دفع أو اختبارات أو build أو deployment، ولم تُلمس أي بيانات تاريخية. موافقة Alternative A — Retain All معتمدة أدناه، ومعيار خطة المخلفات أصبح مستوفي، وBRF-01 لم يُغلق في تلك المهمة (ثم أُغلق رسميًا 2026-12-16 — §21).

---

## 19. سجل موافقة المالك — APPROVED (2026-12-16)

**تاريخ تسجيل القرار:** 2026-12-16 (مهمة توثيق الموافقة فقط؛ لا تغيير في القياسات التاريخية)
**قرار المالك:** **APPROVED**
**البديل المعتمد:** **Alternative A — Retain All: APPROVED**

**النص الحرفي لقرار المالك كما ورد:**

> Owner decision: APPROVED.
>
> Alternative A — Retain All: APPROVED
>
> The historical digest backlog and its associated records must remain unchanged.
>
> This approval explicitly means:
> - Retain all historical `system:digest` notifications.
> - Retain all associated delivery records.
> - Retain all notification audit-trail records.
> - Retain all notification analytics records.
> - Retain all related published-events/outbox records.
> - Preserve orphaned records and records with unknown provenance.
> - Do not delete, archive, soft-delete, expire, or otherwise modify historical records.
> - Do not activate cleanup policies.
> - Do not execute cleanup jobs or SQL data modifications.

**سجل القرار:**
- [x] **البديل A — Retain All** معتمد؛ الإبقاء الكامل على جميع السجلات التاريخية والمرتبطة دون أي تغيير في البيانات.
- [x] **الاحتفاظ بجميع السجلات المرتبطة:** historical `system:digest` notifications (87,646)، delivery records (87,646 digest / 88,472 total)، `notification_audit_trail` (90,154)، `notification_analytics` (88,477)، `published_events`/outbox (7,062؛ منها 11 إشارة digest)، orphaned records (162 delivery + 162 analytics + 528 audit) وسجلات unknown provenance — لا حذف ولا أرشفة ولا soft-delete ولا expire ولا أي تعديل.
- [x] **عدم تفعيل cleanup policies** وعدم تنفيذ cleanup jobs أو SQL data modifications.
- [ ] B — Logical Archival: غير معتمد.
- [ ] C — Controlled Physical Cleanup: غير معتمد؛ لا قبول لمخاطرة provenance ولا تفويض كتابة.
- [ ] بنود backup/restore drill/نافذة تنفيذ/دفعات/حساب كتابة: غير مطلوبة وغير معتمدة ضمن A (لأن A لا يتضمن أي كتابة).

**أثر الموافقة على معايير إغلاق TD-16 (BRF-01) — تقييم صريح:**
- [x] **Backlog cleanup plan approved:** **MET** — موافقة المالك الصريحة على **Alternative A — Retain All** (خطة معالجة/احتفاظ كاملة، دون حذف) تستوفي هذا المعيار.
- [x] **Live `>=2` hourly Production cycles with flat unread/delivery counts:** **MET (مُطابق 2026-12-16؛ انظر §20)** — الدليل التاريخي الخام: دورتان طبيعيتان (repeat) عند `2026-12-15T22:00:00Z` و`23:00:00Z` بعد نشر الإصلاح؛ `digest_created_window=0` و`delivery_created_window=0` في النافذتين؛ ثبات unread/delivery counts. لم تُجرَ أي مراقبة/DB/runtime checks جديدة في هذه المطابقة؛ القياسات التاريخية محفوظة.
- [x] **Tests cover exclusion/dedup:** **MET** وفق الدليل التاريخي المسجل في `BRF-01_REMEDIATION_2026-12-15.md` (red 3 failed files/8 failed tests/9 passed → green 5 files/27 tests + backend typecheck exit 0)؛ لم تُعد الاختبارات في هذه المهمة.
- **النتيجة:** جميع معايير الإغلاق الثلاثة مدعومة بالأدلة (live criterion MET وفق مطابقة §20؛ tests MET تاريخيًا؛ backlog plan MET بموافقة Alternative A). **تم الإغلاق الرسمي لاحقًا بموافقة المالك 2026-12-16:** **BRF-01 أصبحت RESOLVED/CLOSED — 2026-12-16** (§21)؛ active canonical count أصبح **76** (High 5) بعد استبعاد BRF-01؛ Phase 8 acceptance يبقى **NOT MET**؛ overall **80/100 (80%)**؛ Phase 9 gated.

**المصدر:** تعليمات المالك المباشرة (2026-12-16). **حالة الموافقة الحالية:** **APPROVED — Alternative A — Retain All** (للاحتفاظ فقط؛ لا تفويض كتابة أو تنظيف أو أرشفة).

---

## ملحق أ — الملفات المصدرية والحوكمة المفحوصة

**الحوكمة والسياسات:**
- `docs/release/COURTZON_RELEASE_READINESS_PLAN.md` (خاصة Phase 8 / القبول `400–415`)
- `docs/release/COURTZON_RELEASE_PROGRESS.md` (الرأس + القسم 90 + سلطات المستند)
- `docs/release/E2E_SCENARIO_MATRIX.md` (سلامة القراءة فقط/Phase 6 وما يتعلق بالإشعارات)
- `docs/release/BRF-01_REMEDIATION_2026-12-15.md`
- `docs/release/TECHNICAL_DEBT.md` (TD-16/BRF-01/QPF-03/QPF-04)
- `docs/release/OUTSTANDING_ISSUES.md` (OI-12/BRF-01)
- `docs/GOVERNANCE.md`, `docs/data-cascade.md`
- `docs/database/backup_recovery.md`, `docs/database/final-data-cleanup-specification.md`, `docs/database/database-cleanup-audit.md`, `docs/database/production-cleanup-readiness-report.md`, `docs/database/deletion-readiness-assessment.md`
- `docs/enterprise-library/OPS-RUN-01_Backup_Restore.md`, `docs/enterprise-library/TECH-MOD-21_audit-log.md`
- `docs/notification-audit-report.md`, `docs/operations/event-delivery-integrity-audit.md`
- `docs/HANDOVER_CURRENT/33_OBSERVABILITY.md`, `docs/HANDOVER_CURRENT/42_PRODUCTION_BACKUP_VERIFICATION.md`, `docs/HANDOVER_CURRENT/46_PRODUCTION_RESTORE_VERIFICATION.md`
- `docs/operations-runbook.md`, `docs/operations/production-readiness.md` (مواضع backup/retention)

**الكود والمخطط:**
- `backend/src/normal-server.ts` (جدولة digest/cleanup/worker handlers)
- `backend/src/modules/notifications/application/digest-scheduler.service.ts`
- `backend/src/modules/notifications/application/digest.service.ts`
- `backend/src/modules/notifications/application/notification-engine.ts`
- `backend/src/modules/notifications/application/dispatcher.service.ts`
- `backend/src/modules/notifications/application/notification.service.ts`
- `backend/src/modules/notifications/application/audit.service.ts`
- `backend/src/modules/notifications/application/cleanup.service.ts`
- `backend/src/modules/notifications/infrastructure/notification.worker.ts`
- `backend/src/modules/notifications/infrastructure/notification-platform.impl.ts`
- `backend/src/modules/notifications/infrastructure/repositories/digest.repository.ts`
- `backend/src/modules/notifications/infrastructure/repositories/notification.repository.ts`
- `backend/src/modules/notifications/infrastructure/repositories/delivery.repository.ts`
- `backend/src/modules/notifications/infrastructure/repositories/cleanup.repository.ts`
- `backend/src/modules/notifications/infrastructure/repositories/notification-audit.repository.ts`
- `backend/src/modules/notifications/infrastructure/repositories/notification-admin-presentation.repository.ts`
- `backend/src/modules/notifications/infrastructure/providers/in-app.provider.ts`, `provider.interface.ts`
- `backend/src/modules/notifications/presentation/notification.controller.ts`, `notification.routes.ts`, `enterprise-admin.controller.ts`
- `database/baseline/001_courtzon_v3.sql` (مخطط مرجعي للمقارنة)
- `database/migrations/015_notification_enterprise_platform.sql` (بذور cleanup policies)
- اختبارات ذات صلة: `brf-01-digest-feedback.spec.ts`, `digest-scheduler.spec.ts`, `digest-scheduler.service.spec.ts`, `notification.worker.recipient.spec.ts`, `notification.repository.recipient.spec.ts`, `notification-dlq.spec.ts`, `notification-replay.spec.ts`, `notification-templates.integration.spec.ts`, `rule10-dispatch-services.spec.ts` (لم تُشغَّل اختبارات في هذه المهمة؛ الرجوع لنتائج الجلسات السابقة).

**قياسات الإنتاج (قراءة فقط):** جلسات MySQL 8.0.46 عبر `SET SESSION TRANSACTION READ ONLY` (`@@transaction_read_only=1`)؛ سجلات التحقق المؤقتة على مضيف الإنتاج `/tmp/cz-brf-01-plan/` (`measurements*.txt`, `events.txt`) — لا تُعد جزءًا من المستودع.

---

## 20. إعادة مطابقة أدلة المراقبة الحية التاريخية — Decision A (2026-12-16, DOCUMENTATION/EVIDENCE REVIEW ONLY)

**النطاق:** مراجعة الأدلة التاريخية الموجودة فقط للدورتين الطبيعيتين مقابل معيار TD-16 الحرفي دون تغيير الصياغة؛ **لا** مراقبة جديدة، ولا اتصال DB/Redis، ولا فحوصات runtime/اختبارات/builds/CI/Playwright، ولا Docker/deploy، ولا مدفوعات، ولا تعديل كود/مخطط، ولا commit/push. المستندات الأصلية والقياسات التاريخية أعلاه محفوظة كما هي.

**القرار:** **A — `MET — EXISTING EVIDENCE SUFFICIENT`** لمعيار:
> "Over >=2 hourly runs no new system:digest rows for users whose only unread rows are digests; unread/delivery counts flat."

### 20.1 ملفات الدليل المفحوصة (تاريخية؛ لم يُنشأ التقاط جديد)

- نسخ محلية تم فحصها فعليًا (أصل الالتقاط وفق `monitor.py`: `/tmp/cz-brf-01-monitor/`):
  - `C:/Users/mniaz/AppData/Local/Temp/opencode/brf-01/baseline.json` (2,255 B, SHA-256 `D7B499E8F623AB4C2F150B044360A4338E1A7ABAAA60EEEF846DC9820E0519D4`, observed_at `2026-12-15T21:56:53Z`, container_started_at `2026-12-15T21:37:37.817037024Z`).
  - `.../cycle1.json` (4,531 B, SHA-256 `5B6A1EA1776DE0F93818F5102E70CA77CB2A3CCDA790F52308251D00C02CA49C`, observed_at `2026-12-15T22:03:25Z`, window `2026-12-15 21:56:53`→`22:03:25`, execution `22:00:00Z`).
  - `.../cycle2.json` (4,542 B, SHA-256 `07E214E5E1EA36DEA8F6EAECE0A8C8111D8A6D15C886F2D72A988E8D9B369DF6`, observed_at `2026-12-15T23:00:26Z`, window `2026-12-15 22:03:25`→`23:00:25`, execution `23:00:00Z`).
  - `.../summary.json` (2,542 B, SHA-256 `2D3B25C1B0639F9F1BECF9D24E28304AF796AC9DFC7C05340DB4E51233545CBB`, generated_at `2026-12-15T23:00:26Z`؛ مشتق للتحقق المتقاطع فقط).
  - `.../extra-baseline.txt` (912 B, SHA-256 `838B3A0F02497BD3479E68AA1564E2AA7A321F0D511B1DA03E8312CD2956F34E`, 21:58:25؛ سياق pre-fix خارج نافذتي الدورتين).
  - `.../monitor.py` (16,117 B, SHA-256 `DCFDD694EFDE89B73A55B11F7DCB9B8D64F74E66991A750475465A12CC0E3172`؛ تعريفات الاستعلام/النوافذ/اللوجات؛ لم يُشغَّل).
- أدلة المستودع: `docs/release/BRF-01_REMEDIATION_2026-12-15.md` (§2 lifecycle، §4 tests، §5 deployment 1550 fix commit `1976d80f` finished `2026-12-15T21:30:18Z`، §6 dist markers/health)، `COURTZON_RELEASE_PROGRESS.md` §90–§92، `TECHNICAL_DEBT.md` TD-16 BRF-01، `OUTSTANDING_ISSUES.md` OI-12.

### 20.2 تقييم عناصر المعيار

| العنصر | الحكم | الدليل المباشر |
|---|---|---|
| ≥2 دورتين ساعيتين طبيعيتين متميزتين | **MET** | `cycle1.json` و`cycle2.json`: `Processing: hourly_digest` و`Completed: hourly_digest` عند `22:00:00Z` و`23:00:00Z` مع `job_repeat=true`؛ `repeat_job_hourly_processing/completed=1` لكل نافذة؛ `summary.json` إجمالي 2، وdaily/weekly=0. |
| كلتا الدورتين بعد نشر إصلاح BRF-01 | **MET** | الإصلاح `1976d80f` منشور عبر Coolify `1550` finished `2026-12-15T21:30:18Z` (dist markers/health في `BRF-01_REMEDIATION` §5–§6)؛ النشر الحالي `1551`/commit `49bb0354` (child of `1976d80f`؛ docs-only diff)؛ `baseline.json.container_started_at=2026-12-15T21:37:37.817037024Z`؛ الدورتان 22:00/23:00. |
| صفر `system:digest` جديدة للمستخدمين ذوي unread digest فقط | **MET** | في السجلين الخامين: `digest_created_window=["0","0","NULL","NULL"]`؛ `new_digest_recipients_only_digest_unread=["0"]`؛ `new_digest_recipients_with_non_digest_unread=["0"]`؛ `digest_only_unread_users_alltime=["0"]`؛ و`digest.processed frequency=hourly users=0` عند كل تشغيل. |
| ثبات unread counts | **MET** | baseline/cycle1/cycle2 متطابقة: `notification_totals=[88514,88501]`؛ `digest_totals=[87646,87643,2026-11-01 08:00:00,2026-12-15 21:00:05]`؛ digest_unread_users=108؛ users_with_digest_and_other_unread=108. |
| ثبات delivery counts | **MET** | baseline/cycle1/cycle2 متطابقة: `delivery_totals=[88472,87652,820,0,0]`؛ `digest_delivery_totals=[87646,87646,0,0,0]`؛ `delivery_created_window=["0","0"]`؛ `digest_windows=0`. |
| تحديد timestamps ونوافذ القياس | **MET** | baseline `21:56:53Z`؛ cycle1 نافذة `21:56:53Z`→`22:03:25Z`؛ cycle2 نافذة `22:03:25Z`→`23:00:25Z`؛ timestamps التنفيذ 22:00:00Z/23:00:00Z؛ `db_now` داخل كل لقطة. |
| إسناد الدليل للإصدار المنشور المُصلح | **MET (إسناد متقاطع؛ قيد معلن)** | الأدلة من حاوية backend المختارة بـ `monitor.py` و`container_started_at` بعد نشر الإصلاح؛ سجلات النشر الرسمية تثبت الإصلاح live منذ 21:30:18Z؛ **القيد:** ملفات JSON لا تحتوي image digest/tag صريح، لذا الإسناد يعتمد على تقاطع timestamp/container-start مع سجل النشر الرسمي. |

**مباشر مقابل مشتق:** `summary.json` مشتق؛ الاستنتاجات أعلاه تعتمد على الصفوف الخام (`raw_rows`) وأحداث اللوج داخل `baseline.json`/`cycle1.json`/`cycle2.json`. `extra-baseline.txt` يثبت إيقاع pre-fix (108/ساعة) لكنه خارج نافذتي الدورتين ولا يُستخدم كدليل دورة.

**أثر الحالة:** معيار live-monitoring أصبح **MET**؛ عند إعداد §20 كانت BRF-01 لا تزال PARTIALLY VERIFIED / OPEN — High، ثم تم إغلاقها رسميًا بموافقة المالك في 2026-12-16 (§21): **RESOLVED/CLOSED — 2026-12-16**؛ active count **76** (High 5) بعد استبعاد BRF-01؛ Phase 8 acceptance NOT MET؛ overall 80/100؛ Phase 9 gated.

---

## 21. سجل الإغلاق الرسمي لـ BRF-01 بموجب TD-16 — RESOLVED/CLOSED (2026-12-16, OWNER-AUTHORIZED DOCUMENTATION-ONLY CLOSURE)

**النطاق:** إغلاق رسمي موثق فقط بناءً على تفويض المالك الصريح (2026-12-16) والأدلة التاريخية الموثقة ومعايير TD-16 الثلاثة؛ لا كود/DB/Redis/مدفوعات/runtime/tests/builds/CI/Playwright/Docker/deployment؛ لا commit/push؛ القياسات والأدلة التاريخية محفوظة كما هي؛ قرار Alternative A — Retain All وحدود عدم تعديل البيانات محفوظة بالكامل.

### 21.1 معايير TD-16 والأدلة

| المعيار الرسمي (الصياغة الأصلية محفوظة) | الحكم | الدليل |
|---|---|---|
| Tests cover digest exclusion and deduplication | **MET** | `BRF-01_REMEDIATION_2026-12-15.md` §4: red 3 failed files / 8 failed tests / 9 passed → green 5 files / 27 tests + backend typecheck exit 0 (`brf-01-digest-feedback.spec.ts`, digest scheduler/worker tests)؛ دليل تاريخي لم يُعد تشغيله. |
| Over >=2 hourly runs no new system:digest rows for users whose only unread rows are digests; unread/delivery counts flat | **MET** | `COURTZON_RELEASE_PROGRESS.md` §92 + §20 أعلاه: دورتان طبيعيتان `22:00:00Z`/`23:00:00Z`؛ `digest_created_window=0` و`delivery_created_window=0`؛ unread 88,501 total/87,643 digest وdelivery 88,472 total/87,652 queued/820 delivered/87,646 digest queued ثابتة؛ القيد المعلن: JSON الخام لا يحتوي image digest/tag — الإسناد عبر `container_started_at` + سجل النشر `1550`/`1551`. |
| Backlog cleanup plan approved | **MET** | قرار المالك `Owner decision: APPROVED.` — `Alternative A — Retain All: APPROVED` (`§19`): الاحتفاظ بجميع إشعارات `system:digest` التاريخية وكل السجلات المرتبطة (delivery/audit/analytics/published-events/outbox/orphans/unknown-origin) دون حذف/أرشفة/soft-delete/expire/modify ودون تفعيل cleanup policies أو تنفيذ cleanup jobs/SQL data modifications. |

### 21.2 سجل الإغلاق

- **تاريخ الإغلاق:** `2026-12-16`.
- **تفويض المالك:** تفويض صريح بتاريخ 2026-12-16 لإجراء الإغلاق الرسمي لـ BRF-01 استنادًا إلى الأدلة الموثقة ومعايير TD-16 الثلاثة.
- **المبرر المختصر:** المعايير الثلاثة مستوفاة بالأدلة الموجودة؛ الإصلاح البرمجي مُختبر ومنشور (`1976d80f`/Coolify `1550`)؛ مراقبة الدورتين الطبيعيتين مُطابقة Decision A MET؛ خطة المخلفات التاريخية معتمدة كـ Alternative A — Retain All دون أي تعديل بيانات؛ الإغلاق يغيّر حالة الحوكمة فقط ولا يغيّر المخلفات التاريخية.
- **تغيير الحالة:** `PARTIALLY VERIFIED / OPEN — High` → **`RESOLVED/CLOSED — 2026-12-16`**؛ severity High resolved؛ excluded from active count.
- **تحديث الأعداد:** قبل الإغلاق **77** (Critical 0 / High 6 [BRF-01, A11Y6-01/02/16, OI-05, OI-09] / Medium 40 / Low 30 / Informational 1) → بعد الإغلاق **76** (Critical 0 / High 5 [A11Y6-01/02/16, OI-05, OI-09] / Medium 40 / Low 30 / Informational 1)؛ BRF family 10 active (كان 11)؛ اللقطات التاريخية 79/78/77 محفوظة.
- **Phase 8 / التقدم:** المهام 10/10 DONE؛ الحالة `IN_PROGRESS`؛ القبول **NOT MET**؛ overall **80/100 (80%)**؛ Phase 9 gated؛ دون أي تغيير في المقامات.
- **مراجع الأدلة:** `BRF-01_REMEDIATION_2026-12-15.md` §§4–6, §9–§11؛ `COURTZON_RELEASE_PROGRESS.md` §§90–93؛ `TECHNICAL_DEBT.md` TD-16/BRF-01؛ `OUTSTANDING_ISSUES.md` OI-12/BRF-01.
- **السلامة/Git:** توثيق فقط؛ صفر DB/Redis/مدفوعات/runtime/tests/builds/CI/Playwright/Docker/deployment؛ لا تغييرات كود/مخطط؛ لا commit/push؛ التغييرات غير ذات الصلة محفوظة.

## ملحق ب — القيود والحدود المعلنة

1. **أصل الصفوف:** لا يمكن إثبات أن كل صف من 87,646 هو بالضرورة ناتج حلقة وليس digest مشروعًا تاريخيًا؛ التصنيف الجماعي يحتاج قرار مالك صريح.
2. **سياسة retention:** غير محددة لـ `notification_audit_trail`/`notification_analytics`/`notification_delivery`؛ جميع cleanup policies معطلة؛ لا يُستنتج إذن حذف من وجود policy غير مفعلة.
3. **الاسترداد:** backup الحالي سليم hash فقط؛ restore drill غير منفذ؛ PITR نظري (binlogs مفعلة 30 يومًا، GTID OFF) وغير مُختبر.
4. **الـoutbox:** 11 إشارة digest فقط تم ربطها عبر `aggregate_id` النصي؛ لا توجد FKs؛ أي تنظيف مستقبلي يجب أن يحميها ويعيد التحقق.
5. **الـdelivery:** جميع digest deliveries queued/attempts=0؛ ليست دليل محاولة خارجية؛ لا worker يستهلكها؛ سجل MySQL event يمس `notification_queue` القديمة فقط.
6. **عدم تنفيذ أي اختبارات/تعديلات:** لم تُشغّل اختبارات في هذه المهمة (لم تُطلب كتابة كود)؛ لم تُنشأ أي نسخ/جداول مؤقتة؛ لم يُختبر destructive SQL على الإنتاج أو نسخة منه.
7. **التوقيت:** وقت الإنتاج الفعلي UTC عند القياس `2026-12-15 23:26–23:32Z`؛ أي فروق تاريخية في توقيت النظام لا تغيّر الأدلة.

---

**انتهى المستند — الحالة: RESOLVED/CLOSED — 2026-12-16 (owner-authorized formal closure؛ TD-16 criteria MET؛ Alternative A — Retain All محفوظ؛ لا تعديل بيانات) / PLANNING & EVIDENCE RECORD — NOT EXECUTED.**
