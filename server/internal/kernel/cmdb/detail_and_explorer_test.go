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

func TestCMDBClassManager_UpdateInheritanceAndDeleteGuards(t *testing.T) {
	db, eng, ctx := setupCMDBTest(t)

	// 1. Create a parent class and a child subclass
	parentCls, err := eng.CreateClass(ctx, cmdb.CreateClassInput{
		ClassKey:    "StorageArray",
		ParentPath:  "/BaseElement/",
		DisplayName: metadata.I18nText{ZhCN: "存储阵列", EnUS: "Storage Array"},
		Description: metadata.I18nText{ZhCN: "企业存储阵列父类", EnUS: "Enterprise Storage Array"},
		Layer:       "INFRASTRUCTURE",
		IconKey:     "database",
		IsAbstract:  true,
		Traits:      []string{"ManagedAsset"},
		Attributes: []cmdb.ClassAttribute{
			{Name: "capacity_tb", Type: "number", Label: metadata.I18nText{ZhCN: "总容量(TB)", EnUS: "Capacity (TB)"}, Required: true},
		},
	})
	if err != nil {
		t.Fatalf("CreateClass parent failed: %v", err)
	}

	childCls, err := eng.CreateClass(ctx, cmdb.CreateClassInput{
		ClassKey:    "AllFlashSAN",
		ParentPath:  parentCls.ClassPath,
		DisplayName: metadata.I18nText{ZhCN: "全闪存 SAN", EnUS: "All-Flash SAN"},
		Description: metadata.I18nText{ZhCN: "全闪存存储子类", EnUS: "All-Flash SAN"},
		Layer:       "INFRASTRUCTURE",
		IconKey:     "database",
	})
	if err != nil {
		t.Fatalf("CreateClass child failed: %v", err)
	}

	// 2. Update parent class with new attribute + metadata -> must propagate to child via ListClasses
	layer := "INFRASTRUCTURE"
	icon := "server"
	isAbs := true
	updatedParent, err := eng.UpdateClass(ctx, parentCls.ID, cmdb.UpdateClassInput{
		DisplayName: &metadata.I18nText{ZhCN: "企业存储阵列"},
		Description: &metadata.I18nText{ZhCN: "已更新描述"},
		Layer:       &layer,
		IconKey:     &icon,
		IsAbstract:  &isAbs,
		Traits:      []string{"ManagedAsset", "RedundantPower"},
		Attributes: []cmdb.ClassAttribute{
			{Name: "capacity_tb", Type: "number", Label: metadata.I18nText{ZhCN: "总容量(TB)", EnUS: "Capacity (TB)"}, Required: true},
			{Name: "raid_level", Type: "", Label: metadata.I18nText{}},
			{Name: "raid_level", Type: "string", Label: metadata.I18nText{ZhCN: "重复忽略"}},
			{Name: " ", Type: "string"},
		},
	})
	if err != nil {
		t.Fatalf("UpdateClass parent failed: %v", err)
	}
	if len(updatedParent.Attributes) != 2 {
		t.Fatalf("expected 2 deduplicated attributes on parent, got %d", len(updatedParent.Attributes))
	}

	// Verify child inherited raid_level dynamically!
	allClasses, err := eng.ListClasses(ctx)
	if err != nil {
		t.Fatalf("ListClasses failed: %v", err)
	}
	var foundChild *cmdb.ClassMeta
	for i := range allClasses {
		if allClasses[i].ID == childCls.ID {
			foundChild = &allClasses[i]
			break
		}
	}
	if foundChild == nil {
		t.Fatalf("child class not found in ListClasses")
	}
	hasRaid := false
	for _, a := range foundChild.InheritedAttributes {
		if a.Name == "raid_level" {
			hasRaid = true
		}
	}
	if !hasRaid {
		t.Fatalf("expected child class to inherit raid_level from parent, got %+v", foundChild.InheritedAttributes)
	}

	// 3. Error branches on UpdateClass
	if _, err := eng.UpdateClass(ctx, parentCls.ID, cmdb.UpdateClassInput{}); err == nil {
		t.Fatalf("expected error when no fields provided to UpdateClass")
	}
	if _, err := eng.UpdateClass(ctx, 999999, cmdb.UpdateClassInput{Layer: &layer}); err == nil {
		t.Fatalf("expected ErrClassNotFound for missing class")
	}

	// 4. DeleteClass guards: root, missing, parent with children, class with CIs
	for _, c := range allClasses {
		if c.ClassPath == "/BaseElement/" {
			if err := eng.DeleteClass(ctx, c.ID); err == nil {
				t.Fatalf("expected root BaseElement delete to be rejected")
			}
		}
	}
	if err := eng.DeleteClass(ctx, 999999); err == nil {
		t.Fatalf("expected ErrClassNotFound when deleting unknown class")
	}
	if err := eng.DeleteClass(ctx, parentCls.ID); err == nil {
		t.Fatalf("expected ErrClassHasChildren when deleting parent with subclass")
	}

	// Create a CI under childCls -> deleting childCls must be rejected
	ci, err := eng.CreateCI(ctx, cmdb.CreateCIInput{
		CICode:       "SAN-TEST-01",
		ClassKey:     childCls.ClassKey,
		Name:         metadata.I18nText{ZhCN: "测试全闪存储", EnUS: "Test SAN"},
		CustomFields: map[string]any{"capacity_tb": 120, "raid_level": "RAID10"},
	})
	if err != nil {
		t.Fatalf("CreateCI under childCls failed: %v", err)
	}
	if err := eng.DeleteClass(ctx, childCls.ID); err == nil {
		t.Fatalf("expected ErrClassHasCIs when deleting class with active CI")
	}

	// Remove CI directly (with mandatory L0 tenant_id predicate), then delete childCls and parentCls cleanly
	if err := db.ExecTenant(ctx, "DELETE FROM cmdb_ci_instance WHERE tenant_id = ? AND id = ?", 1001, ci.ID); err != nil {
		t.Fatalf("cleanup CI failed: %v", err)
	}
	if err := eng.DeleteClass(ctx, childCls.ID); err != nil {
		t.Fatalf("DeleteClass childCls failed after CI removed: %v", err)
	}
	if err := eng.DeleteClass(ctx, parentCls.ID); err != nil {
		t.Fatalf("DeleteClass parentCls failed after child removed: %v", err)
	}
}
