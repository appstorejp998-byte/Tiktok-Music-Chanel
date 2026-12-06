# OpenBot VHS Agents

Bộ agent dành cho dự án VHS Glass / VHS Studio của kênh TikTok Music.

## Thành phần

- `VHS Music Lead.md`: điều phối yêu cầu, phân việc và tổng hợp kết quả.
- `VHS Feature Designer.md`: nghiên cứu và đề xuất tính năng, không viết code.
- `VHS UI Dev.md`: sửa giao diện Electron/React/HTML của VHS Glass App.
- `VHS Engine Dev.md`: sửa lõi Python tải nhạc, lời, dịch và render MP4.
- `VHS QA Tester.md`: kiểm thử thực tế và chốt ĐẠT/LỖI.
- `Dr Eggbot VHS Agent Factory.md`: agent chuyên phỏng vấn để thiết kế thêm agent một nhiệm vụ cho dự án VHS.
- `agents-manifest.json`: manifest tham khảo để nhập/chuyển sang hệ thống agent.

## Cách dùng trong Claude

Bộ prompt này đã được chuyển thành skill Claude có tên `/vhs-lead`. Trong Claude, gọi `/vhs-lead` rồi viết yêu cầu ngay sau đó. Nếu không có agent phụ riêng, skill sẽ chuyển vai trò tuần tự trong cùng phiên và nói rõ từng bước.

Ví dụ: `/vhs-lead Sửa lỗi nút xuất video, rồi kiểm tra MP4 đầu ra.`

## Phạm vi thư mục

Các agent được thiết kế cho thư mục dự án:

`D:\Creation\Tiktok\Tiktok Music Chanel`

OpenBot marketplace URL tham chiếu: https://openbot.run/marketplace/agents/openbot-curated-agent-dr-eggbot-v2

Lưu ý: trang OpenBot không thể được truy cập trực tiếp trong phiên này do giới hạn mạng, nên manifest dùng schema trung tính gồm `name`, `description`, `system_prompt`, `allowed_paths` và `handoffs`. Khi nhập vào OpenBot, hãy ánh xạ các trường này theo giao diện hoặc schema phiên bản bạn đang dùng.
