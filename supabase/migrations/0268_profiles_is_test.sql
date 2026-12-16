-- علامة «حساب تجربة» على البروفايل.
--
-- ليه: تنبيهات الأوبس بتروح لكل حساب role='ops'، وفيه أوردرات تجربة بتوقف
-- وتبعت تنبيهات على موبايل المالك عن حاجات مش حقيقية. العلامة دي هي اللي
-- بتخلي البوابة (_ops_recipients) تعرف تتخطى بيانات التجربة.
--
-- بالـids مش بنمط رقم: عميل حقيقي ممكن ياخد رقم في المدى ده بعدين، وساعتها
-- تنبيه حقيقي هيتكتم. القايمة دي اتظبطت من الأرقام اللي المالك بعتها
-- (شوبات ٠١٢٩٩٠٠٠٣٠١–٣١٠، مناديب ٠١١٩٩٠٠٠٢٠١–٢١٠، كباتن ٠١٥٩٩٠٠٠٤٠١–٤٠٣،
-- عملاء ٠١٠٩٩٠٠٠١٠١–١٢٠) + حسابين QA بكلمة المالك.

alter table public.profiles add column if not exists is_test boolean not null default false;

comment on column public.profiles.is_test is
  'حساب تجربة/QA. تنبيهات الأوبس على الموبايل بتتخطى الأوردرات اللي طرف من أطرافها حساب تجريبي. مفيش أي أثر على الصلاحيات أو البيانات.';

update public.profiles set is_test = true
 where id in (
  ('bd13b40c-0dcd-401a-8ca7-d4e8a6abdf1c'::uuid),
  ('afae8d69-5196-4a4d-a0c8-97d521817a89'::uuid),
  ('84526a5d-40e0-4d45-aecf-27abff17d57b'::uuid),
  ('e6b4bff9-8b9e-466d-b2da-7f68ee5c62d0'::uuid),
  ('e692074d-3c6b-45ab-ad0f-87aa9742f0ce'::uuid),
  ('2a4d0af6-bae6-4a70-9c19-a08f00cd0ed3'::uuid),
  ('8e024213-e8c1-415a-83c5-bf522ecca8c3'::uuid),
  ('6b9be67b-ff36-44b2-bc45-265f32381e86'::uuid),
  ('04960f51-13b7-4076-a2f5-2d0a386ddd97'::uuid),
  ('acac48a5-e6e3-4d83-98a2-928416770cdb'::uuid),
  ('6ce42243-d0d1-44df-94cc-924a75fbff29'::uuid),
  ('8a217583-42f3-4cd8-bd10-f909e0a5db9d'::uuid),
  ('aeeb240c-b0a9-47b8-aee8-8c2371b9fc1b'::uuid),
  ('2b1d0c95-56ca-46bf-b080-b47ff51082ba'::uuid),
  ('6cd97dd5-d346-4b32-b3b9-79ca96768fad'::uuid),
  ('ea124c64-11d3-4308-bb81-f11d33e9f52d'::uuid),
  ('83e3ae49-1cd2-4b1d-a277-234d67011c62'::uuid),
  ('40886833-b173-4235-9a67-d2b4b047ffcf'::uuid),
  ('2338e7a9-eb4f-466f-8b0e-83ee18de88f6'::uuid),
  ('af2aa485-5986-4f15-87f6-247f587e2133'::uuid),
  ('c3bc2d6f-acec-44f1-a420-426cd38aaf30'::uuid),
  ('f23729ca-2068-44a6-ab27-f20531714426'::uuid),
  ('e25cc7c0-0ed8-44e0-a2ae-ca94f8c31c0b'::uuid),
  ('4e5c8863-26f7-4039-a8ae-d006f1d9d5dd'::uuid),
  ('f22c5a81-c42f-4d05-98cb-b9581e1f1317'::uuid),
  ('836ef75d-f636-4b38-9650-169d7bbe5e68'::uuid),
  ('6f7062b7-aae7-4757-822b-bdf61cd88635'::uuid),
  ('acc953d4-9138-424a-92ef-0a31e225b947'::uuid),
  ('5aea986f-a1f8-483b-b4e8-75b096204b13'::uuid),
  ('5ff5038a-dec8-4e90-a787-be3b2ac00696'::uuid),
  ('97b97ecf-ab04-452a-a678-e40d730320fd'::uuid),
  ('642686ba-eb77-4aba-b19f-baecf2092b3d'::uuid),
  ('c8ceb0b4-e991-4242-bba5-f15960ebdb4a'::uuid),
  ('d8820d54-de5c-4eda-af00-0b69e698ff28'::uuid),
  ('1ebe09ce-b854-40c9-bfa4-411dea548f10'::uuid),
  ('c48e6040-9147-4559-926b-bb2ae32673f1'::uuid),
  ('cfe7ecbb-f4cf-4b96-b834-8a25279245e7'::uuid),
  ('161bf05d-e16d-43bf-81f1-b31d06b6479d'::uuid),
  ('50af04a4-1ddf-459c-9b28-3672f394c47d'::uuid),
  ('f289b714-8ca2-483b-8ca4-55d7f747ee86'::uuid),
  ('d5651242-ccab-4190-864d-9b92e18a8508'::uuid),
  ('5b90b88b-3ba9-4372-923d-f0cfad152661'::uuid),
  ('c8af78f0-2526-4bd7-aa61-74d063fa10db'::uuid),
  ('0e53266b-8b7c-41be-a980-0d8c77950deb'::uuid),
  ('24f46c29-bc39-4782-a43d-a881c891d00b'::uuid)
 );
