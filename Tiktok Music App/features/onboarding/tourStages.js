export const TOUR_STAGES = [
  {
    id: 'home',
    badge: 'Màn hình 1',
    label: '1 · Trang chủ & Chọn nhạc',
    steps: [
      {
        target: 'search',
        title: 'Tìm bài hát hoặc dán đường dẫn trực tiếp',
        desc: 'Gõ tên bài hát, tên ca sĩ vào thanh tìm kiếm trên cùng — hoặc dán thẳng đường dẫn YouTube, Spotify, SoundCloud để tải nguồn nhạc chất lượng cao.',
        tips: ['Gõ tên bài (hoặc nhấn Enter ngay lúc này để tìm thử bài mẫu!)', 'Tự động ưu tiên bản nhạc gốc rõ lời, chuẩn âm']
      },
      {
        target: 'local_open',
        title: 'Mở tệp nhạc trong máy & Kho video đã xuất',
        desc: 'Nếu bạn đã có sẵn file nhạc MP3 / WAV / M4A (nhạc Remix, Speed Up tự làm), bấm "Mở tệp nhạc" để dựng ngay mà không cần mạng. Bấm "Video đã xuất" để mở lại các clip cũ.',
        tips: ['Hỗ trợ chọn trực tiếp tệp âm thanh từ ổ cứng máy tính']
      },
      {
        target: 'discovery',
        title: 'Bắt trend nhanh từ Bảng xếp hạng',
        desc: 'Chưa biết làm bài gì? Chọn ngay các bài đang thịnh hành trên iTunes, Spotify, Billboard theo từng quốc gia bên dưới — bấm 1 chạm là chuyển thẳng sang màn hình cắt nhạc.',
        tips: ['Bấm "Qua màn tiếp →" bên dưới: App sẽ mở sẵn bài mẫu "A Thousand Years" ở Màn hình 2!']
      }
    ]
  },
  {
    id: 'editor',
    badge: 'Màn hình 2 (Ví dụ: A Thousand Years)',
    label: '2 · Chỉnh sửa video',
    steps: [
      {
        target: 'timeline',
        title: 'Kéo dải sóng cắt đoạn điệp khúc hay nhất',
        desc: 'Ví dụ với bài "A Thousand Years": kéo 2 tay cầm màu xanh hai đầu để chọn đoạn điệp khúc (0:48 – 1:14), hoặc giữ chuột ở vùng sáng giữa để trượt cả khung chọn. Bấm "Đoạn hay gợi ý" nếu muốn tự bắt đúng cao trào.',
        tips: ['Phím cách (Space): Nghe / Dừng đoạn cắt', 'Phím [ và ]: Cắt nhanh điểm Đầu / Cuối tại vị trí đang nghe']
      },
      {
        target: 'subtitles',
        title: 'Phụ đề song ngữ & Tự khớp nhịp giọng hát GPU',
        desc: 'Lời gốc và bản dịch Tiếng Việt hiện khớp theo giọng hát. Bấm trực tiếp vào ô chữ để sửa câu từ, hoặc bấm "⚡ Tự khớp giọng hát" để bộ lọc tách giọng trung tâm căn chuẩn từng câu.',
        tips: ['Mở "Công cụ phụ đề" để Đổi xưng hô anh/em, Căn câu dài 2 dòng, hoặc Dán bản dịch nhanh', 'Phím M: Gán mốc câu đang chọn theo nhịp nghe · Ctrl+Z: Hoàn tác']
      },
      {
        target: 'preview',
        title: 'Khung xem thử 9:16 & Giao diện chữ',
        desc: 'Khung điện thoại 9:16 bên trái mô phỏng chính xác bố cục video dọc trên TikTok. Bạn có thể sửa Tên bài / Ca sĩ hiển thị và mở "Kiểu chữ & Bố cục" ở cột kế bên để đổi phông chữ, cỡ chữ, vị trí.',
        tips: ['Chữ luôn được căn tự động trong vùng an toàn để không bị nút Tim / Bình luận TikTok che khuất']
      },
      {
        target: 'export_box',
        title: 'Chép lời đăng, Mốc giây & Xuất video MP4',
        desc: 'Cột bên phải tạo sẵn Lời đăng kèm Thẻ xu hướng (#) (#AThousandYears #ChristinaPerri) và Mốc giây chuẩn. Bấm "Thêm vào danh sách chờ" để gom xuất nhiều bài hoặc bấm "Xuất ngay" để xuất MP4 luôn.',
        tips: ['Bấm "Qua màn tiếp →" để chuyển sang Màn hình 3 · Xuất video & Mẹo đăng TikTok!']
      }
    ]
  },
  {
    id: 'publish',
    badge: 'Màn hình 3 · Xuất video',
    label: '3 · Đăng TikTok & AI Dịch',
    steps: [
      {
        target: 'publish_panel',
        title: '2 Tệp MP4 xuất ra & Mẹo đăng TikTok không bao giờ tắt tiếng',
        desc: 'Ở màn hình 3 - Xuất video, mỗi bài xuất sẵn 2 file MP4: bản "- co nhac.mp4" để xem/đăng Reels; riêng khi đăng TikTok nhạc bản quyền, hãy chọn bản không tiếng "- Tiktok.mp4" rồi ghép nhạc gốc trên TikTok.',
        tips: [
          'Dùng tệp Mốc giây (.txt) để biết chính xác đoạn cắt bắt đầu từ giây thứ mấy (VD: 0:48.0)',
          'Trên TikTok: bấm Thêm âm thanh → Tìm "A Thousand Years" → Kéo khớp đúng mốc 0:48 là khớp chữ 100%!'
        ]
      },
      {
        target: 'settings_btn',
        title: 'Nâng cấp AI Dịch lời mượt như lời hát thật (30 giây)',
        desc: 'App luôn dịch được ngay cả khi chưa cài khóa. Tuy nhiên, bạn nên gắn thêm 1 mã kết nối Gemini hoặc Groq miễn phí (14.400 lượt/ngày) trong mục Cài đặt để AI dịch ẩn dụ và xưng hô anh–em mượt nhất.',
        tips: ['Chỉ cần dán lưu 1 lần duy nhất, tự động xoay vòng không lo giới hạn lượt miễn phí'],
        showAiActions: true
      }
    ]
  }
];
