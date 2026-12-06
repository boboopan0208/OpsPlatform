package cmdb_test

import (
	"testing"

	"ops-platform/server/internal/kernel/cmdb"
	"ops-platform/server/internal/kernel/metadata"
)

func TestCIDetailLinksActivitiesCentered3HopSubgraphAndExpand(t *testing.T) {
	_, eng, ctx := setupCMDBTest(t)

	// Create 2 classes + 3 CIs + 2 relations so we have a multi-hop chain: SVC -> APP -> VM
	if _, err := eng.CreateClass(ctx, cmdb.CreateClassInput{
		ClassKey:    "Server",
		ParentPath:  "/BaseElement/",
		DisplayName: metadata.I18nText{ZhCN: "服务器", EnUS: "Server"},
		Description: metadata.I18nText{ZhCN: "服务器节点", EnUS: "Server"},
		Layer:       "INFRASTRUCTURE",
	}); err != nil {
		t.Fatalf("create Server class: %v", err)
	}
	ci1, err := eng.CreateCI(ctx, cmdb.CreateCIInput{
		CICode: "SVC-PAY", ClassKey: "Server", Name: metadata.I18nText{ZhCN: "支付服务", EnUS: "Payment Service"},
	})
	if err != nil {
		t.Fatalf("create ci1: %v", err)
	}
	ci2, err := eng.CreateCI(ctx, cmdb.CreateCIInput{
		CICode: "APP-PAY", ClassKey: "Server", Name: metadata.I18nText{ZhCN: "支付应用", EnUS: "Payment App"},
	})
	if err != nil {
		t.Fatalf("create ci2: %v", err)
	}
	ci3, err := eng.CreateCI(ctx, cmdb.CreateCIInput{
		CICode: "VM-DB-01", ClassKey: "Server", Name: metadata.I18nText{ZhCN: "数据库虚机", EnUS: "DB VM"},
	})
	if err != nil {
		t.Fatalf("create ci3: %v", err)
	}
	if _, err := eng.CreateRelation(ctx, cmdb.CreateRelationInput{RelKey: "DEPENDS_ON", SourceCIID: ci1.ID, TargetCIID: ci2.ID}); err != nil {
		t.Fatalf("rel1: %v", err)
	}
	if _, err := eng.CreateRelation(ctx, cmdb.CreateRelationInput{RelKey: "DEPENDS_ON", SourceCIID: ci2.ID, TargetCIID: ci3.ID}); err != nil {
		t.Fatalf("rel2: %v", err)
	}

	// Fetch detail of middle node ci2
	det, err := eng.GetCIDetail(ctx, ci2.ID)
	if err != nil {
		t.Fatalf("GetCIDetail failed: %v", err)
	}
	if det.CI.CICode != "APP-PAY" || len(det.RelatedAssets) != 2 {
		t.Fatalf("unexpected CI detail: code=%s assets=%d", det.CI.CICode, len(det.RelatedAssets))
	}

	// Inline update CI profile
	desc := "Core payment application node"
	company := "Apex Global HQ"
	site := "CN-EAST / Shanghai HQ"
	impact := "1-Extensive/Widespread"
	urgency := "1-Critical"
	cat := "Application > Core > Payment"
	tag := "ASSET-SH-001"
	serial := "SN-99887766"
	mfg := "Huawei"
	status := "ACTIVE"
	env := "PROD"
	region := "CN-EAST"
	updated, err := eng.UpdateCI(ctx, ci2.ID, cmdb.UpdateCIInput{
		Name:            &metadata.I18nText{ZhCN: "支付应用-更新", EnUS: "Payment App Updated"},
		LifecycleStatus: &status,
		EnvTier:         &env,
		SiteRegion:      &region,
		CompanyName:     &company,
		SiteName:        &site,
		Description:     &desc,
		Impact:          &impact,
		Urgency:         &urgency,
		ProductCategory: &cat,
		TagNumber:       &tag,
		SerialNumber:    &serial,
		Manufacturer:    &mfg,
		CustomFields:    map[string]any{"cpu_cores": 64},
	}, 1501, "admin")
	if err != nil {
		t.Fatalf("UpdateCI failed: %v", err)
	}
	if updated.CI.TagNumber != tag || len(updated.Activities) == 0 {
		t.Fatalf("expected updated tag & activity log, got tag=%s acts=%d", updated.CI.TagNumber, len(updated.Activities))
	}

	// Add explicit note + cross-module record link + person link
	if _, err := eng.AddCIActivity(ctx, ci2.ID, "NOTE", "Verified redundant power supply", 1501, "admin"); err != nil {
		t.Fatalf("AddCIActivity failed: %v", err)
	}
	if _, err := eng.AddCIActivity(ctx, ci2.ID, "NOTE", "   ", 1501, "admin"); err == nil {
		t.Fatalf("expected empty activity error")
	}
	rLink, err := eng.LinkCIRecord(ctx, ci2.ID, "CHANGE", "9001", "CHG-202612-0001", "DB Expansion", "CHANGED_BY", "admin")
	if err != nil {
		t.Fatalf("LinkCIRecord failed: %v", err)
	}
	if _, err := eng.LinkCIRecord(ctx, ci2.ID, "INVALID", "1", "X", "Y", "", "admin"); err == nil {
		t.Fatalf("expected invalid targetType error")
	}
	pLink, err := eng.LinkCIPerson(ctx, ci2.ID, "SUPPORT_GROUP", 1401, "华东运维组", "Supported by", "admin")
	if err != nil {
		t.Fatalf("LinkCIPerson failed: %v", err)
	}

	det2, err := eng.GetCIDetail(ctx, ci2.ID)
	if err != nil || len(det2.RelatedItems) == 0 || len(det2.People) == 0 {
		t.Fatalf("expected linked record & person in detail: err=%v items=%d people=%d", err, len(det2.RelatedItems), len(det2.People))
	}

	// ±3-hop centered subgraph + 1-hop double-click neighbor expand
	sg, err := eng.GetCenteredSubgraph(ctx, ci1.ID, 3)
	if err != nil {
		t.Fatalf("GetCenteredSubgraph failed: %v", err)
	}
	if sg.CenterCIID != ci1.ID || len(sg.Nodes) != 3 || len(sg.Edges) != 2 {
		t.Fatalf("expected 3-node 2-edge ±3-hop subgraph, got nodes=%d edges=%d", len(sg.Nodes), len(sg.Edges))
	}
	exp, err := eng.ExpandNodeNeighbors(ctx, ci1.ID)
	if err != nil || exp.MaxHops != 1 || len(exp.Nodes) != 2 {
		t.Fatalf("ExpandNodeNeighbors failed: err=%v nodes=%d", err, len(exp.Nodes))
	}

	// Clean up links & test relation deletion + closure rebuild
	var linkID int64
	for _, ch := range rLink.ID {
		linkID = linkID*10 + int64(ch-'0')
	}
	if err := eng.UnlinkCIRecord(ctx, ci2.ID, linkID, "admin"); err != nil {
		t.Fatalf("UnlinkCIRecord failed: %v", err)
	}
	var pLinkID int64
	for _, ch := range pLink.ID {
		pLinkID = pLinkID*10 + int64(ch-'0')
	}
	if err := eng.UnlinkCIPerson(ctx, ci2.ID, pLinkID); err != nil {
		t.Fatalf("UnlinkCIPerson failed: %v", err)
	}
	if len(det2.RelatedAssets) > 0 {
		if err := eng.DeleteRelation(ctx, det2.RelatedAssets[0].RelationID); err != nil {
			t.Fatalf("DeleteRelation failed: %v", err)
		}
	}
}
