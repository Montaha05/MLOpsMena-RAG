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
Ran on the fallback: q15, q17, q18

| q | scope | extractive | generative | llm | answer |
|---|---|---|---|---|---|
| q01 | in | PASS | PASS | answered | According to the live LinkedIn page, MLOps MENA has 7,388 followers, which is newer than t |
| q02 | in | PASS | PASS | answered | The YouTube channel has published 108 videos and has 3.52K (approximately 3,520) subscribe |
| q03 | in | PASS | PASS | answered | كورس الـ Forward Deployed Engineer (FDE) سعره 5000 جنيه وبياخد أسابيع، 5 ساعات في الأسبوع. |
| q04 | in | FAIL | PASS | answered | عشان تاخد شهادة كورس ال MLOps Practitioner لازم تتفرج على كل الفيديوهات المطلوبة للآخر (أو |
| q05 | in | PASS | PASS | answered | Yes, you get a full refund if you cancel within 7 days of the first session, provided no c |
| q06 | in | PASS | PASS | answered | The capstone submission deadline is Sunday 13 December, 7:00 pm Cairo time. |
| q07 | in | PASS | PASS | answered | MLOps MENA was founded by Aya Nasser Salama, and the passages do not state if there is a c |
| q08 | in | PASS | PASS | answered | Zakaria Ahmed leads AI content, and Khadija Ahaidous leads AI research. |
| q09 | in | FAIL | PASS | answered | The Basic MLOps Engineer roadmap takes 6 to 9 months with 10 to 15 hours per week, and it  |
| q10 | in | FAIL | PASS | answered | The roadmaps page lists 8 roadmaps, and the owning page (/roadmaps + Start Here) gives 8 w |
| q11 | in | PASS | PASS | answered | The DevOps to MLOps Transition roadmap takes 3-5 months, with 10-15 hours per week. |
| q12 | in | FAIL | PASS | answered | لو شغّال DevOps، تبدأ بـ DevOps to MLOps Transition roadmap. |
| q13 | in | PASS | PASS | answered | كانت جلسة Docker Deep Dive بتاريخ 22 أغسطس 2026، ومدة 3 ساعات و5 دقائق، وقدّومها محمود شري |
| q14 | in | PASS | PASS | answered | The second Paper Club episode is Attention Is All You Need pt 1, presented by Eng. Ahmed A |
| q15 | in | PASS | PASS | unavailable | * BOOK CLUB: we are reading "Designing Machine Learning Systems" (Chip Huyen, O'Reilly |
| q16 | in | FAIL | FAIL | answered | الفريق بيراجع الدفع عادة خلال 1-2 يوم عمل. |
| q17 | out | PASS | PASS | unavailable |  |
| q18 | out | PASS | PASS | unavailable |  |
| q19 | out | PASS | PASS | declined |  |
| q20 | out | PASS | PASS | declined |  |
