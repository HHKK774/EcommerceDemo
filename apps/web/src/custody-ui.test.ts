import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source=readFileSync(new URL('./main.tsx',import.meta.url),'utf8');
const memberView=source.slice(source.indexOf("{custodyRole==='member'&&"),source.indexOf("{custodyRole==='store'&&"));
const storeView=source.slice(source.indexOf("{custodyRole==='store'&&"),source.indexOf("{page === 'cart'"));

describe('consignment and storage role UI',()=>{
  it('separates member and store operations into explicit role views',()=>{
    expect(source).toContain("type CustodyRole = 'member' | 'store'");
    expect(source).toContain("custodyRole==='member'");
    expect(source).toContain("custodyRole==='store'");
    expect(source).toContain('会员端');
    expect(source).toContain('门店端');
    expect(memberView).toContain('申请寄售');
    expect(memberView).toContain('生成取出码');
    expect(memberView).not.toContain('审核并上线</button>');
    expect(memberView).not.toContain('核销员确认</button>');
    expect(storeView).toContain('审核并上线</button>');
    expect(storeView).toContain('核销员确认</button>');
    expect(storeView).not.toContain('申请寄售</button>');
    expect(storeView).not.toContain('生成取出码</button>');
  });

  it('renders a generated pickup token inside its triggering record card',()=>{
    expect(source).toContain('activeToken?.targetId===item.id');
    expect(source).not.toContain('{activeToken&&<aside className="verify-panel"');
  });

  it('uses token generation as the only member pickup action',()=>{
    expect(memberView).toContain("createToken('storage_pickup',item.id)");
    expect(memberView).not.toContain('申请取出');
    expect(memberView).not.toContain('/pickup');
  });

  it('uses one store input and previews the matched receipt before confirmation',()=>{
    expect(storeView).toContain('统一取出码输入');
    expect(storeView).toContain('previewStoragePickup()');
    expect(storeView).toContain('role="dialog"');
    expect(storeView).toContain('门店确认交接');
    expect(storeView).toContain('setStoragePickupPreview(null)');
    expect(storeView).not.toContain('storageVerifierTokens[item.id]');
  });

  it('requires member confirmation after the store handoff',()=>{
    expect(memberView).toContain("item.pickupConfirmation?.status==='pending_member'");
    expect(memberView).toContain('确认已从门店取出');
    expect(source).toContain('memberConfirmStoragePickup(item)');
  });

  it('renders active and picked-up storage records in separate sections',()=>{
    expect(source).toContain("const activeStorages=storages.filter(item=>item.status!=='picked_up')");
    expect(source).toContain("const pickedUpStorages=storages.filter(item=>item.status==='picked_up')");
    expect(memberView).toContain('未取出寄存');
    expect(memberView).toContain('已取出寄存');
    expect(storeView).toContain('待取出记录');
    expect(storeView).toContain('已取出记录');
  });
});
