ECORP CHECK-IN · NETLIFY + SUPABASE

Netlify xác thực Google ID token, kiểm tra nhân viên trong Supabase rồi ghi
điểm danh. Ảnh chỉ hiển thị trong form trên thiết bị và không được tải lên.

Cấu hình Netlify Functions

- GOOGLE_CLIENT_ID dùng cho Google Identity Services.
- SUPABASE_URL là https://rblmnphkwqgmjpfoyfzb.supabase.co.
- SUPABASE_SECRET_KEY là secret key của project mới.
- GOOGLE_SHEET_ID và GOOGLE_SERVICE_ACCOUNT_JSON dùng cho Google Sheets API.
  Service account cần quyền Chỉnh sửa trên bảng đích.
- ENABLE_SUPABASE_SYNC=true bật đồng bộ nhân viên và điểm danh.
- SYNC_SECRET bảo vệ hai endpoint chạy đồng bộ thủ công. Gửi khóa qua header
  X-Sync-Secret khi POST tới sync-employees-manual hoặc sync-checkins-manual.

Các file SQL trong supabase/migrations cấu hình project mới. Hai migration
đã được áp dụng cho project rblmnphkwqgmjpfoyfzb. Tab NHÂN VIÊN là nguồn danh
sách nhân viên. Lịch cập nhật danh sách chạy lúc 06:00 giờ Việt Nam mỗi ngày.
Lịch đồng bộ lượt điểm danh chạy mỗi 5 phút trên bản production đã publish.
Tab CHECKIN chỉ nhận dữ liệu ở A:J, với F trống và J là CheckinId.

Kiểm tra trước khi chuyển site chính

1. Dùng môi trường thử với dữ liệu thử và bảng đích riêng. Thêm origin preview
   vào OAuth client nếu dùng Google Sign-In trên preview.
2. Kiểm tra tài khoản hợp lệ và tài khoản ngoài danh sách. Gửi một lượt và
   gửi lại cùng CheckinId. Xác nhận Supabase lưu đúng một bản ghi.
3. Chạy đồng bộ thủ công. Xác nhận CHECKIN có một dòng, F trống, và chạy lại
   không sinh thêm dòng. Kiểm tra các công thức từ K trở đi.
4. Cấu hình biến Production và publish khi bản thử đã đạt. Giữ lại cấu hình
   APPS_SCRIPT_URL để có thể publish lại bản Netlify cũ nếu cần khôi phục.
   Lịch sử CHECKIN cũ tiếp tục nằm trong Google Sheets.
