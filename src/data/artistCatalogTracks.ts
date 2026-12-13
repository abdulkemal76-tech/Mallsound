import type { Track } from '../types/music';

// v110 — katalog artis yang diperluas atas keluhan pengguna: halaman
// Hindia cuma berisi 2 lagu (Secukupnya dari playlist mood + Evaluasi
// bawaan yang sampulnya rusak) dan Bernadya cuma 8 (hasil seed iTunes).
// Setiap entri di bawah diverifikasi satu-satu pada 13 Des 2026:
// youtubeVideoId dicek lewat oEmbed (judul + channel resmi/Topic),
// durasi + album + sampul diambil dari data iTunes resmi. Lagu yang
// tidak lolos verifikasi (Voice Note Anggia, Janji Palsu, Berminat,
// Perkara Tubuh, Masa Sepi) sengaja TIDAK dimasukkan daripada
// menampilkan durasi/sampul karangan.
function t(
  id: string,
  title: string,
  artist: string,
  album: string,
  genre: string,
  durationSec: number,
  youtubeVideoId: string,
  releaseYear: number,
  playsCount: number,
  coverUrl: string,
): Track {
  return {
    id,
    title,
    artist,
    album,
    genre,
    durationSec,
    coverUrl,
    audioUrl: '',
    rawPreviewUrl: '',
    youtubeVideoId,
    bitrateLabel: '256kbps AAC / YT Full',
    releaseYear,
    playsCount,
    lyrics: [],
  };
}

const MENARI_COVER =
  'https://is1-ssl.mzstatic.com/image/thumb/Music123/v4/2a/da/57/2ada5765-472f-3193-11a3-861db06da99d/cover.jpg/600x600bb.jpg';
const SIALNYA_COVER =
  'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/9c/9f/80/9c9f80d1-cb53-db64-9bca-03f06cd1000c/24UMGIM57224.rgb.jpg/600x600bb.jpg';
const TERLINTAS_COVER =
  'https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/d8/bb/8c/d8bb8c81-ddb9-e427-a18b-c385afae12c2/23UMGIM65225.rgb.jpg/600x600bb.jpg';

export const ARTIST_CATALOG_TRACKS: Track[] = [
  // --- Hindia ---
  t('hindia_evaluasi', 'Evaluasi', 'Hindia', 'Menari Dengan Bayangan', 'Indie Senja', 194, 'nneH6vs3ah8', 2019, 210000000, MENARI_COVER),
  t('hindia_rumah_ke_rumah', 'Rumah Ke Rumah', 'Hindia', 'Menari Dengan Bayangan', 'Indie Senja', 277, 'pjhOjHDX0A8', 2019, 180000000, MENARI_COVER),
  t('hindia_membasuh', 'Membasuh', 'Hindia feat. Rara Sekar', 'Menari Dengan Bayangan', 'Indie Senja', 374, '0FiJfOviW4U', 2019, 150000000, MENARI_COVER),
  t('hindia_besok_mungkin_kita_sampai', 'Besok Mungkin Kita Sampai', 'Hindia', 'Menari Dengan Bayangan', 'Indie Senja', 241, 'R3rN3xIQzy4', 2019, 120000000, MENARI_COVER),
  t('hindia_cincin', 'Cincin', 'Hindia', 'Lagipula Hidup Akan Berakhir', 'Indie Senja', 266, 'S0Kez6MERGE', 2023, 160000000, 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/7f/5f/99/7f5f99c7-1ddd-93cb-9b79-7efec9d6dd53/cover.jpg/600x600bb.jpg'),
  t('hindia_kita_ke_sana', 'Kita Ke Sana', 'Hindia', 'Lagipula Hidup Akan Berakhir', 'Indie Senja', 283, 'DrulgpXAGCA', 2023, 90000000, 'https://is1-ssl.mzstatic.com/image/thumb/Music126/v4/dc/0f/bb/dc0fbb02-3c68-ee46-632d-24e564d88771/cover.jpg/600x600bb.jpg'),
  t('hindia_untuk_apa', 'Untuk Apa', 'Hindia', 'Menari Dengan Bayangan', 'Indie Senja', 379, 'wCwBwLmPqdY', 2019, 80000000, MENARI_COVER),
  t('hindia_dehidrasi', 'Dehidrasi', 'Hindia feat. Petra Sihombing', 'Menari Dengan Bayangan', 'Indie Senja', 239, '7-rqq-HYC4k', 2019, 70000000, MENARI_COVER),
  t('hindia_belum_tidur', 'Belum Tidur', 'Hindia feat. Sal Priadi', 'Menari Dengan Bayangan', 'Indie Senja', 221, 'KsC2QAZDc8Y', 2019, 65000000, MENARI_COVER),
  t('hindia_apapun_yang_terjadi', 'Apapun yang Terjadi', 'Hindia', 'Menari Dengan Bayangan', 'Indie Senja', 229, 'OPGP8pMehv4', 2019, 60000000, MENARI_COVER),
  t('hindia_masalah_masa_depan', 'Masalah Masa Depan', 'Hindia', 'Masalah Masa Depan - Single', 'Indie Senja', 286, '1Z_Zx34_iT0', 2023, 55000000, 'https://is1-ssl.mzstatic.com/image/thumb/Music126/v4/90/93/85/90938563-bb79-3a20-d3d8-ce68cb131b49/cover.jpg/600x600bb.jpg'),

  // --- Bernadya ---
  t('bernadya_lama_lama', 'Lama-Lama', 'Bernadya', 'Sialnya, Hidup Harus Tetap Berjalan', 'Pop Alternatif', 185, 'rrZ70sRLiQU', 2024, 85000000, SIALNYA_COVER),
  t('bernadya_terlintas', 'Terlintas', 'Bernadya', 'Terlintas - EP', 'Pop Alternatif', 236, 'zgpLofekayo', 2023, 75000000, TERLINTAS_COVER),
  t('bernadya_berlari', 'Berlari', 'Bernadya', 'Sialnya, Hidup Harus Tetap Berjalan', 'Pop Alternatif', 203, 'BqAVFWqgwUQ', 2024, 50000000, SIALNYA_COVER),
  t('bernadya_sinyal_sinyal', 'Sinyal-Sinyal', 'Bernadya', 'Terlintas - EP', 'Pop Alternatif', 230, 'YOJvsNA4U9U', 2023, 45000000, TERLINTAS_COVER),
  t('bernadya_asumsi', 'Asumsi', 'Adrian Khalif & Bernadya', 'HARAP-HARAP EMAS', 'Pop Alternatif', 262, '9-T_4JCmcho', 2024, 40000000, 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/97/28/60/972860fa-43c4-da2f-3d6b-1d65188a3856/198704145087_Cover.jpg/600x600bb.jpg'),
];
