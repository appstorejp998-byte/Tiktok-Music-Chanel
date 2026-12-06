# Hướng dẫn chạy QA VHS trên Windows

## Vì sao ảnh 2 nói “chưa kiểm tra”?

Ảnh 2 không có nghĩa là các mục đó chắc chắn bị lỗi. Nó có nghĩa phiên kiểm tra trước chỉ đọc code và metadata, chưa thể mở giao diện Electron Windows để thao tác thật.

Các mục như tìm bài, nghe thử, dịch lời, xuất MP4 và hủy render cần chạy trong đúng môi trường Windows của ứng dụng, vì app gọi `python.exe`, Electron, FFmpeg Windows, font Windows và các dịch vụ trực tuyến.

## Cách chạy Electron trực tiếp

Mở PowerShell trong thư mục:

```powershell
cd "D:\Creation\Tiktok\Tiktok Music Chanel\Tiktok Music App"
```

Nếu đây là lần đầu chạy hoặc `node_modules` chưa đúng máy Windows:

```powershell
npm ci
```

Sau đó build và mở app:

```powershell
npm run build
npm start
```

`npm start` thực hiện build renderer trước rồi gọi Electron.

Nếu PowerShell chặn script, dùng:

```powershell
Set-ExecutionPolicy -Scope Process Bypass
npm start
```

## Chạy bộ QA tự động

Từ thư mục dự án, nhấp đúp:

```text
Chay QA Tiktok Windows.bat
```

Hoặc mở PowerShell:

```powershell
cd "D:\Creation\Tiktok\Tiktok Music Chanel"
Set-ExecutionPolicy -Scope Process Bypass
.\QA-Windows.ps1 -InstallDependencies -RunRendererBuild -OpenApp
```

Script sẽ kiểm tra dependency, cài package Windows, build renderer, kiểm tra cú pháp JS/Python, kiểm tra MP4 và mở Electron. Báo cáo được lưu thành `QA report YYYYMMDD-HHMMSS.txt`.

## Checklist thao tác thủ công

Sau khi cửa sổ Electron mở, kiểm tra theo thứ tự này:

1. Tìm `Stronger` hoặc một bài có trong thư viện.
2. Chọn đúng kết quả, xác nhận tiêu đề và nghệ sĩ không bị đổi sai.
3. Chọn đoạn nhạc, bấm nghe thử và xác nhận âm thanh phát được.
4. Mở lời bài hát, xác nhận mốc thời gian tăng đúng và không bị chồng.
5. Dịch lời sang tiếng Việt bằng Gemini/Codex nếu đã cấu hình khóa.
6. Xuất video có nhạc.
7. Mở MP4 vừa xuất, kiểm tra hình dọc 1080×1920, hình ảnh, phụ đề và âm thanh.
8. Xuất video không nhạc.
9. Mở MP4 không nhạc, xác nhận không còn audio stream.
10. Bắt đầu một tác vụ dài rồi bấm hủy. Xác nhận app không treo và có thể thao tác tác vụ mới.
11. Thử một bài chưa có video mẫu. App phải báo chưa có video, không mở nhầm video Stronger.
12. Kiểm tra thư mục `Video Tiktok`, xác nhận file mới có tên đúng và không ghi đè nhầm file cũ.

## Điều kiện đạt

Chỉ ghi `ĐẠT` khi build thành công, app mở được, luồng tìm/chọn/nghe thử hoạt động, lời và dịch lời hoạt động, xuất được cả hai loại MP4, thao tác hủy không làm app treo, và kiểm tra hình ảnh bằng mắt không phát hiện lỗi rõ ràng.

Nếu một mục không chạy được vì thiếu API, mạng, FFmpeg, Codex hoặc Gemini, ghi `CHƯA KIỂM TRA` kèm lý do; không gọi toàn bộ luồng là ĐẠT.
