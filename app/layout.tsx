import type {Metadata} from 'next';
import './globals.css';
export const metadata:Metadata={title:'CƠM TRƯA 365',description:'Đặt cơm nhanh – Ăn trưa vui vẻ!',manifest:'/manifest.webmanifest'};
export default function Layout({children}:{children:React.ReactNode}){return <html lang="vi"><body>{children}</body></html>}
