import {test} from 'node:test';import assert from 'node:assert/strict';import {parseMenu,totals,message,fold,portionPrice} from '../lib/domain';
const sample=`THỰC ĐƠN NGÀY MAI THỨ 5/17/12/2026.
/-rose /-rose /-rose
1.chả nem tôm thịt +bánh gối rau dấm.
2.bún chả thịt nướng.
3.cá bống kho gừng.
4.thịt kho trứng gà.
5.tôm nớt rang thịt.
6.sườn xào chua ngọt.
7.đùi gà rút xương áp chảo.
8.cá tầm rang muối.
9.bắp giò ba chỉ luộc.
10.giò nạc,chả nạc pha mỡ .
11.cá trắm đen hấp xì dầu.
12.rau củ quả luộc.
13.khoai tây xào thịt bò.
14.canh xương ngan gà hầm măng khô.
15.canh cải nấu thịt.
16.chè bưởi cốm non.`;
test('Mẫu Zalo: đúng 16 món, đúng ngày, giữ tên và tổ hợp',()=>{const p=parseMenu(sample);assert.equal(p.items.length,16);assert.equal(p.date,'2026-12-17');assert.equal(p.warnings.length,0);assert.equal(p.items[0].name,'Chả nem tôm thịt + bánh gối rau dấm');assert.equal(p.items[4].name,'Tôm nớt rang thịt');});
test('Các định dạng ngày',()=>{for(const sep of ['/','-','.'])assert.equal(parseMenu(`Thực đơn 17${sep}12${sep}2026\n1.Cá`).date,'2026-12-17');});
test('Ngày mai tại Việt Nam và qua năm',()=>assert.equal(parseMenu('Ngày mai\nCá','2026-12-31').date,'2027-01-01'));
test('Cảnh báo thứ sai và trùng món',()=>{const p=parseMenu('Thứ 2 17/12/2026\n1.Cá\n2.Cá');assert.equal(p.warnings.length,2);});
test('Từ chối ngày không tồn tại',()=>assert.throws(()=>parseMenu('31/02/2026')));
test('Tổng suất không nhân số món; giữ tổ hợp khi copy',()=>{const orders=[{name:'Đức',portions:[{items:['a','b'],names:['Cá','Rau'],quantity:2,price:35000,note:'Ít cơm'}]}];assert.deepEqual(totals(orders),{quantity:2,money:70000});assert.match(message('2026-12-17',orders),/Cá \+ Rau ×2/);assert.equal(totals([]).money,0);});
test('Tìm không dấu',()=>assert.equal(fold('Đức'),'duc'));
test('Định giá món mua lẻ riêng, ghép món suất và số lượng',()=>{
  const base=40000;
  const meal={price:45000,standalone:false};
  const single={price:50000,standalone:true};
  const singleAtBase={price:null,standalone:true};
  assert.equal(portionPrice(base,[meal]),45000);
  assert.equal(portionPrice(base,[single]),50000,'single item does not add a meal base price');
  assert.equal(portionPrice(base,[singleAtBase]),40000,'unconfigured single item falls back to base price');
  assert.equal(portionPrice(base,[{price:0,standalone:true}]),40000,'zero-priced standalone item uses the base fallback');
  assert.equal(portionPrice(base,[meal,single]),95000);
  assert.equal(portionPrice(base,[meal,single,{price:30000,standalone:true}]),125000);
  assert.equal(totals([{portions:[{items:['meal','single'],quantity:2,price:portionPrice(base,[meal,single]),note:''}]}]).money,190000);
});
