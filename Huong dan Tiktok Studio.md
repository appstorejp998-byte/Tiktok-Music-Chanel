# Tạo video VHS bằng tên bài hát

## Lần đầu trên máy tính

Mở **Tiktok Studio.exe** và bấm **Đăng nhập Codex**. Hoàn tất đăng nhập theo cửa sổ hiện ra. Sau đó quay lại Tiktok Studio.

Nếu dùng **ModelAPI.vn**, bấm **ModelAPI.vn** trong ứng dụng, nhập khóa API và bấm **Tải danh sách model**. Chọn một model trong danh sách rồi bấm **Lưu**. Windows mã hóa khóa theo tài khoản người dùng hiện tại. Khi mở lại mục này, ô khóa để trống. Bạn có thể tải lại danh sách bằng khóa đã lưu, nhập khóa mới để thay hoặc bấm **Bỏ khóa đã lưu** để quay lại đăng nhập Codex.

## Mỗi bài hát mới

1. Mở **Tiktok Studio.exe** trong thư mục dự án.
2. Nhập tên bài rồi bấm **Tạo video**. Có thể nhập thêm tên nghệ sĩ để phân biệt các bài trùng tên, chẳng hạn `Mary On A Cross - Ghost`. Tiktok Studio tự tìm bản thu trên YouTube, đối chiếu tên bài, nghệ sĩ và thời lượng khi có dữ liệu, rồi tải và cắt đoạn theo mốc lời. Nếu chưa tìm hoặc tải được bản phù hợp, bạn vẫn có thể mở bản không tiếng.
3. Khi có nhiều bài trùng tên, chọn đúng nghệ sĩ trong danh sách. Ví dụ, tìm **Stronger** rồi chọn **Stronger (What Doesn't Kill You) – Kelly Clarkson**. Ứng dụng ưu tiên tìm lời có mốc trên LRCLIB. Codex chọn đoạn nổi bật khoảng 25–35 giây, dịch sang tiếng Việt và ngắt dòng. Mẫu VHS xuất MP4 với vệt quét và phụ đề đổi theo từng câu.
4. Bấm **Mở bản có nhạc** để nghe và kiểm tra lời khớp. Dùng **Mở bản không tiếng** để lấy MP4 ghép nhạc qua **Sounds** trong TikTok Studio. Nút **Mốc ghép nhạc** mở tệp ghi nguồn lời, đoạn cần chọn và mốc câu hát đầu. Các tệp nằm trong thư mục **Video Tiktok**.

Nếu TikTok cắt sẵn bản âm thanh, dùng câu hát đầu trong tệp TXT để căn. Nếu đoạn đó không nằm trong phần âm thanh được chọn, hãy dùng một đoạn khác có trong TikTok.

Để chỉ định bản thu, dán link của một video YouTube, dán link trực tiếp đến tệp đầy đủ như MP3, M4A hoặc WAV, hoặc bấm **Chọn bản thu**. Với link YouTube, ứng dụng lấy âm thanh từ đúng video trong link. Nếu bản thu có đoạn mở đầu khác, hãy nghe lại để kiểm tra phụ đề có khớp. Tiktok Studio dùng `yt-dlp` và Node.js để tải từ YouTube. Tệp mốc ghép nhạc ghi link YouTube đã dùng.

## Cách phụ đề xuống dòng

Codex chèn ngắt dòng theo cụm nghĩa và mẫu VHS giữ đúng các ngắt dòng đó. Với lời trên một dòng dài, trình dựng chọn điểm ngắt dựa trên độ rộng hiển thị. Ví dụ, cụm **thập giá** nằm trọn trong dòng **Maria trên thập giá**.
