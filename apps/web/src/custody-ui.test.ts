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

  it('keeps a requested pickup in the ordinary stored or overdue card state',()=>{
    expect(source).toContain("item.history.some(entry=>entry.action==='request_pickup')");
    expect(source).not.toContain("item.status==='pickup_pending'");
  });
});
