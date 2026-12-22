self.addEventListener('install',()=>self.skipWaiting());self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
// Không cache dữ liệu đơn hàng hoặc API; tránh hiển thị thành công khi offline.
