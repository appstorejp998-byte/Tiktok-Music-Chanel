export const TOUR_STAGES = [
  {
    id: 'home',
    badge: 'Màn hình 1',
    label: '1. Tìm bài hát',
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
        tips: ['Chuyển sang bước Chỉnh sửa video để xem ví dụ với bài “A Thousand Years”.']
      }
    ]
  },
  {
    id: 'editor',
    badge: 'Màn hình 2 (Ví dụ: A Thousand Years)',
    label: '2. Chỉnh sửa video',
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
        tips: ['Chuyển sang bước Xuất video để xem cách mở tệp và thêm nhạc trên TikTok.']
      }
    ]
  },
  {
    id: 'publish',
    badge: 'Màn hình 3 · Xuất video',
    label: '3. Xuất video',
    steps: [
      {
        target: 'publish_panel',
        title: 'Xem video đã xuất và chuẩn bị đăng TikTok',
        desc: 'Màn hình này hiển thị hàng đợi, video đã xuất và các tệp kết quả. Tùy chế độ xuất đã chọn, ứng dụng có thể tạo video có nhạc, video không tiếng để ghép nhạc gốc trên TikTok, cùng tệp ghi mốc thời gian.',
        tips: [
          'Mở tệp mốc (.txt) để xem thời điểm bắt đầu và kết thúc của đoạn nhạc trong bài gốc.',
          'Nếu dùng video không tiếng, hãy thêm đúng bài nhạc trong TikTok và căn theo mốc hiển thị.'
        ]
      },
      {
        target: 'settings_btn',
        title: 'Thiết lập dịch lời bằng AI',
        desc: 'Ứng dụng có thể dùng dịch vụ dịch mặc định. Bạn cũng có thể thêm khóa Gemini hoặc Groq trong Cài đặt để dùng các dịch vụ AI này. Hạn mức tùy theo tài khoản và chính sách của nhà cung cấp.',
        tips: ['Chỉ nhập khóa API từ tài khoản của bạn và kiểm tra hạn mức, điều khoản sử dụng của dịch vụ.'],
        showAiActions: true
      }
    ]
  }
];
