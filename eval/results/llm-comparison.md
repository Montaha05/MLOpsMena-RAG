# Extractive vs generative, on the same 20 questions

| branch | in scope | out of scope | total |
|---|---|---|---|
| extractive (no LLM) | 11/16 | 4/4 | 15/20 |
| generative (LLM) | 15/16 | 4/4 | 19/20 |
| generative, cited span only | 14/16 | 4/4 | 18/20 |

Fixed: q04, q09, q10, q12
Still failing: q16
Regressed: none
Answered where the extractive path declined: none
Ran on the fallback: q16

| q | scope | extractive | generative | llm | answer |
|---|---|---|---|---|---|
| q01 | in | PASS | PASS | answered | According to the live LinkedIn page, MLOps MENA has 7,388 followers, which is newer than t |
| q02 | in | PASS | PASS | answered | The YouTube channel has published 108 videos and has 3.52K subscribers as of 9 Dec 2026 (s |
| q03 | in | PASS | PASS | answered | كورس الـ FDE بياخد أسابيع، 5 ساعات في الأسبوع، وسعره 5000 جنيه مصري. |
| q04 | in | FAIL | PASS | answered | عشان تاخد شهادة كورس ال MLOps Practitioner لازم تتفرج على كل الفيديوهات المطلوبة للآخر (أو |
| q05 | in | PASS | PASS | answered | Yes, you get a full refund if you cancel within 7 days of the first session, provided no c |
| q06 | in | PASS | PASS | answered | The capstone submission deadline is Sunday 13 December, 7:00 pm Cairo time. |
| q07 | in | PASS | PASS | answered | Aya Nasser Salama is the founder, and whether there is a co-founder is not stated. |
| q08 | in | PASS | PASS | answered | Zakaria Ahmed leads AI content, and Khadija Ahaidous leads AI research. |
| q09 | in | FAIL | PASS | answered | The Basic MLOps Engineer roadmap takes 6 to 9 months with 10 to 15 hours per week, and it  |
| q10 | in | FAIL | PASS | answered | The roadmaps page lists 8 roadmaps, and they contain 322 free resources in total (while th |
| q11 | in | PASS | PASS | answered | The DevOps to MLOps Transition roadmap takes 3–5 months (10–15 hours per week). |
| q12 | in | FAIL | PASS | answered | لو شغّال DevOps، تبدأ بخريطة التعلم الخاصة بانتقال مهندسي ديف أوبس إلى إم إل أوبس (DevOps  |
| q13 | in | PASS | PASS | answered | كانت جلسة Docker Deep Dive بتاريخ 22 أغسطس 2026، وكانت مدتها 3 س و5 د، وقدمها محمود شريف و |
| q14 | in | PASS | PASS | answered | The second Paper Club episode is Attention Is All You Need pt 1, presented by Eng. Ahmed A |
| q15 | in | PASS | PASS | answered | The Book Club is reading "Designing Machine Learning Systems" by Chip Huyen, presented by  |
| q16 | in | FAIL | FAIL | unavailable | Vodafone Cash (محفظة موبايل) وارفع إثبات الدفع. 3) الفريق بيراجع الدفع عادة خلال 2–1 يوم ع |
| q17 | out | PASS | PASS | declined |  |
| q18 | out | PASS | PASS | declined |  |
| q19 | out | PASS | PASS | declined |  |
| q20 | out | PASS | PASS | declined |  |
