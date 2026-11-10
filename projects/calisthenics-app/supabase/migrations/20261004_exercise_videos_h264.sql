-- Exercise demo clips filmed on a phone were stored in Supabase as raw HEVC.
-- Desktop browsers can't decode HEVC: audio plays, the frame stays black.
-- Each HEVC clip was re-uploaded to Cloudinary (transcoded to H.264); this
-- repoints exercises_gallery.video_url at the H.264 copy. Clips that were
-- already H.264 are left alone. New uploads go to Cloudinary directly
-- (AddExerciseScreen → uploadVideoToCloudinary).

UPDATE exercises_gallery g
SET video_url = m.new_url
FROM (VALUES
  ('https://wrqhlwprevvcepjrbrea.supabase.co/storage/v1/object/public/exercise-videos/exercises/1788683464917_5cznfsl460a.mp4', 'https://res.cloudinary.com/lwfbixc6/video/upload/f_mp4,vc_h264,q_auto/ovgp0ompiqny9uawznpo.mp4'),
  ('https://wrqhlwprevvcepjrbrea.supabase.co/storage/v1/object/public/exercise-videos/exercises/1788771820411_1wco5tclk4m.mp4', 'https://res.cloudinary.com/lwfbixc6/video/upload/f_mp4,vc_h264,q_auto/gyimixf6touqbaihm7fm.mp4'),
  ('https://wrqhlwprevvcepjrbrea.supabase.co/storage/v1/object/public/exercise-videos/exercises/1788683527281_krmi1z8oiij.mp4', 'https://res.cloudinary.com/lwfbixc6/video/upload/f_mp4,vc_h264,q_auto/vydhomzpqitwxwcg9clt.mp4'),
  ('https://wrqhlwprevvcepjrbrea.supabase.co/storage/v1/object/public/exercise-videos/exercises/1788771790008_lm9640v3y2.mp4', 'https://res.cloudinary.com/lwfbixc6/video/upload/f_mp4,vc_h264,q_auto/fkhfomy3moiqgjenc86y.mp4'),
  ('https://wrqhlwprevvcepjrbrea.supabase.co/storage/v1/object/public/exercise-videos/exercises/1788683481684_copl4q4yfen.mp4', 'https://res.cloudinary.com/lwfbixc6/video/upload/f_mp4,vc_h264,q_auto/rouyerhxhourcehb8uea.mp4'),
  ('https://wrqhlwprevvcepjrbrea.supabase.co/storage/v1/object/public/exercise-videos/exercises/1788772089625_kivn5cp7758.mp4', 'https://res.cloudinary.com/lwfbixc6/video/upload/f_mp4,vc_h264,q_auto/ubc15hewikmst3yh80jm.mp4'),
  ('https://wrqhlwprevvcepjrbrea.supabase.co/storage/v1/object/public/exercise-videos/exercises/1788772043856_ra9nqmcygip.mp4', 'https://res.cloudinary.com/lwfbixc6/video/upload/f_mp4,vc_h264,q_auto/mwrn0932u65za39cwz3k.mp4'),
  ('https://wrqhlwprevvcepjrbrea.supabase.co/storage/v1/object/public/exercise-videos/exercises/1788772205496_46wbi5rdwtu.mp4', 'https://res.cloudinary.com/lwfbixc6/video/upload/f_mp4,vc_h264,q_auto/qfs8vx9cumep4hiz5arm.mp4'),
  ('https://wrqhlwprevvcepjrbrea.supabase.co/storage/v1/object/public/exercise-videos/exercises/1788772151880_9ybhb9pu3m.mp4', 'https://res.cloudinary.com/lwfbixc6/video/upload/f_mp4,vc_h264,q_auto/bs0pnhnq4wrwepelcyz8.mp4'),
  ('https://wrqhlwprevvcepjrbrea.supabase.co/storage/v1/object/public/exercise-videos/exercises/1788772338464_j0fgelr7d2.mp4', 'https://res.cloudinary.com/lwfbixc6/video/upload/f_mp4,vc_h264,q_auto/vnzzxhake9zo0xqfasxf.mp4'),
  ('https://wrqhlwprevvcepjrbrea.supabase.co/storage/v1/object/public/exercise-videos/exercises/1789393911831_rqmr0c5c6vr.mp4', 'https://res.cloudinary.com/lwfbixc6/video/upload/f_mp4,vc_h264,q_auto/ucwhirgmr4a5eqq0vjfw.mp4'),
  ('https://wrqhlwprevvcepjrbrea.supabase.co/storage/v1/object/public/exercise-videos/exercises/1789393876170_h86u6tx4x5i.mp4', 'https://res.cloudinary.com/lwfbixc6/video/upload/f_mp4,vc_h264,q_auto/hefebam1sgvchzoghsu3.mp4'),
  ('https://wrqhlwprevvcepjrbrea.supabase.co/storage/v1/object/public/exercise-videos/exercises/1788772271521_piq721cjd9.mp4', 'https://res.cloudinary.com/lwfbixc6/video/upload/f_mp4,vc_h264,q_auto/l9yoo9ogkrewjmgkvfga.mp4'),
  ('https://wrqhlwprevvcepjrbrea.supabase.co/storage/v1/object/public/exercise-videos/exercises/1789393944667_5pvdmlmlx7q.mp4', 'https://res.cloudinary.com/lwfbixc6/video/upload/f_mp4,vc_h264,q_auto/o4sa4ejegzuk5ugrywhj.mp4'),
  ('https://wrqhlwprevvcepjrbrea.supabase.co/storage/v1/object/public/exercise-videos/exercises/1789394192211_t18hdgt41v.mp4', 'https://res.cloudinary.com/lwfbixc6/video/upload/f_mp4,vc_h264,q_auto/panmt6ybift0of5qzqxh.mp4'),
  ('https://wrqhlwprevvcepjrbrea.supabase.co/storage/v1/object/public/exercise-videos/exercises/1789394034287_5p6bjtgtmi.mp4', 'https://res.cloudinary.com/lwfbixc6/video/upload/f_mp4,vc_h264,q_auto/kg3h3yej6nqhrt4qlmjp.mp4'),
  ('https://wrqhlwprevvcepjrbrea.supabase.co/storage/v1/object/public/exercise-videos/exercises/1789393920692_kj7yzuvl6i.mp4', 'https://res.cloudinary.com/lwfbixc6/video/upload/f_mp4,vc_h264,q_auto/jmsbxoogfvfob3vvingd.mp4'),
  ('https://wrqhlwprevvcepjrbrea.supabase.co/storage/v1/object/public/exercise-videos/exercises/1789394267557_69xht65mwk.mp4', 'https://res.cloudinary.com/lwfbixc6/video/upload/f_mp4,vc_h264,q_auto/ap7osazxj3hlfkqngpws.mp4'),
  ('https://wrqhlwprevvcepjrbrea.supabase.co/storage/v1/object/public/exercise-videos/exercises/1789394238952_xwv92psj6t9.mp4', 'https://res.cloudinary.com/lwfbixc6/video/upload/f_mp4,vc_h264,q_auto/fkomecrdcswnwg8cbupd.mp4'),
  ('https://wrqhlwprevvcepjrbrea.supabase.co/storage/v1/object/public/exercise-videos/exercises/1789394221811_kstsl90ythc.mp4', 'https://res.cloudinary.com/lwfbixc6/video/upload/f_mp4,vc_h264,q_auto/gmrv0glekua4qlalm3yl.mp4'),
  ('https://wrqhlwprevvcepjrbrea.supabase.co/storage/v1/object/public/exercise-videos/exercises/1789394250866_onadjngqukc.mp4', 'https://res.cloudinary.com/lwfbixc6/video/upload/f_mp4,vc_h264,q_auto/xtllsugrtxc967ekx81h.mp4'),
  ('https://wrqhlwprevvcepjrbrea.supabase.co/storage/v1/object/public/exercise-videos/exercises/1789394435362_2pan6evhiie.mp4', 'https://res.cloudinary.com/lwfbixc6/video/upload/f_mp4,vc_h264,q_auto/fvsht664uxsukuv8dkab.mp4'),
  ('https://wrqhlwprevvcepjrbrea.supabase.co/storage/v1/object/public/exercise-videos/exercises/1789394340961_zu8oab67xbh.mp4', 'https://res.cloudinary.com/lwfbixc6/video/upload/f_mp4,vc_h264,q_auto/k7txufiijucixg1cjepx.mp4'),
  ('https://wrqhlwprevvcepjrbrea.supabase.co/storage/v1/object/public/exercise-videos/exercises/1789394302355_kgm9a18x3uk.mp4', 'https://res.cloudinary.com/lwfbixc6/video/upload/f_mp4,vc_h264,q_auto/blz0hxhfohyhji0bwf4h.mp4'),
  ('https://wrqhlwprevvcepjrbrea.supabase.co/storage/v1/object/public/exercise-videos/exercises/1789394404203_val6lmwsfhn.mp4', 'https://res.cloudinary.com/lwfbixc6/video/upload/f_mp4,vc_h264,q_auto/g3y4q1rugcyr2lw4fyzz.mp4'),
  ('https://wrqhlwprevvcepjrbrea.supabase.co/storage/v1/object/public/exercise-videos/exercises/1789545842483_gxug307md29.mp4', 'https://res.cloudinary.com/lwfbixc6/video/upload/f_mp4,vc_h264,q_auto/abnp9mdxmlij6zv8bd9s.mp4'),
  ('https://wrqhlwprevvcepjrbrea.supabase.co/storage/v1/object/public/exercise-videos/exercises/1789545864542_6zbhr7nhm5h.mp4', 'https://res.cloudinary.com/lwfbixc6/video/upload/f_mp4,vc_h264,q_auto/qu6jnlw43rrloloroqjr.mp4'),
  ('https://wrqhlwprevvcepjrbrea.supabase.co/storage/v1/object/public/exercise-videos/exercises/1789545851944_rmmxzf8gdwl.mp4', 'https://res.cloudinary.com/lwfbixc6/video/upload/f_mp4,vc_h264,q_auto/djv35bnib2medbk9qmow.mp4'),
  ('https://wrqhlwprevvcepjrbrea.supabase.co/storage/v1/object/public/exercise-videos/exercises/1789545822300_ipatvc6k63d.mp4', 'https://res.cloudinary.com/lwfbixc6/video/upload/f_mp4,vc_h264,q_auto/dcizyhwxvbh8dae779s4.mp4'),
  ('https://wrqhlwprevvcepjrbrea.supabase.co/storage/v1/object/public/exercise-videos/exercises/1789545894764_uz34msv3ktg.mp4', 'https://res.cloudinary.com/lwfbixc6/video/upload/f_mp4,vc_h264,q_auto/uronwazcs73nr3zx1iw9.mp4'),
  ('https://wrqhlwprevvcepjrbrea.supabase.co/storage/v1/object/public/exercise-videos/exercises/1789615988033_en2g06adzt.mp4', 'https://res.cloudinary.com/lwfbixc6/video/upload/f_mp4,vc_h264,q_auto/timuy7pxlmeqgjqlbxv8.mp4'),
  ('https://wrqhlwprevvcepjrbrea.supabase.co/storage/v1/object/public/exercise-videos/exercises/1789550418989_vr6px17xsw.mp4', 'https://res.cloudinary.com/lwfbixc6/video/upload/f_mp4,vc_h264,q_auto/ce2t1znydw2axr2umr2i.mp4'),
  ('https://wrqhlwprevvcepjrbrea.supabase.co/storage/v1/object/public/exercise-videos/exercises/1789545876703_hatpnganud.mp4', 'https://res.cloudinary.com/lwfbixc6/video/upload/f_mp4,vc_h264,q_auto/nbdxalu9k3vv84jybgu0.mp4'),
  ('https://wrqhlwprevvcepjrbrea.supabase.co/storage/v1/object/public/exercise-videos/exercises/1789616013581_zxy8d9iro7d.mp4', 'https://res.cloudinary.com/lwfbixc6/video/upload/f_mp4,vc_h264,q_auto/impbadtmkumvpxafamki.mp4'),
  ('https://wrqhlwprevvcepjrbrea.supabase.co/storage/v1/object/public/exercise-videos/exercises/1789616043076_y2gyodtr4u.mp4', 'https://res.cloudinary.com/lwfbixc6/video/upload/f_mp4,vc_h264,q_auto/rpjpr5e0pc9ej2ptcqbx.mp4'),
  ('https://wrqhlwprevvcepjrbrea.supabase.co/storage/v1/object/public/exercise-videos/exercises/1789615999393_qhghkjvsx.mp4', 'https://res.cloudinary.com/lwfbixc6/video/upload/f_mp4,vc_h264,q_auto/yjhhujn9pa4lfaopsqv3.mp4'),
  ('https://wrqhlwprevvcepjrbrea.supabase.co/storage/v1/object/public/exercise-videos/exercises/1789616027488_whi281cy8a.mp4', 'https://res.cloudinary.com/lwfbixc6/video/upload/f_mp4,vc_h264,q_auto/ar59fnpvxtnxocioe1nz.mp4'),
  ('https://wrqhlwprevvcepjrbrea.supabase.co/storage/v1/object/public/exercise-videos/exercises/1789616091112_gsozrbpcfh4.mp4', 'https://res.cloudinary.com/lwfbixc6/video/upload/f_mp4,vc_h264,q_auto/geh6wgp56fo3i8ili75i.mp4'),
  ('https://wrqhlwprevvcepjrbrea.supabase.co/storage/v1/object/public/exercise-videos/exercises/1789616071926_0n4l8psx2pwn.mp4', 'https://res.cloudinary.com/lwfbixc6/video/upload/f_mp4,vc_h264,q_auto/hhrumvwg9uvhrswmv5a6.mp4')
) AS m(old_url, new_url)
WHERE g.video_url = m.old_url;
