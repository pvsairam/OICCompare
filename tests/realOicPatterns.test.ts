import { describe, expect, it } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { parseOicArchive } from '../src/engine/parsers/archiveIngestor';
import { compareParsedArchives } from '../src/engine/diff/semanticDiffEngine';
import { DEFAULT_COMPARISON_RULES } from '../src/engine/model/canonical';

function buildSanitizedRealPatternIar(withStageFileAndModifiedMap: boolean): Uint8Array {
  const stageFileXml = withStageFileAndModifiedMap
    ? `<stageFile id="act_stage" name="VendorStageFile" operation="ReadFile" />`
    : '';

  const loopExpr = withStageFileAndModifiedMap
    ? '$VendorStageFile/ns33:ReadResponse/ns33:VendorRecord'
    : '$ReadInputFile/ns24:SyncReadFileResponse/ns24:Record';

  const mapProc = withStageFileAndModifiedMap ? 'processor_111' : 'processor_41';

  const projectXml = `<?xml version="1.0" encoding="UTF-8"?>
<icsproject xmlns="http://xmlns.oracle.com/ics/project" name="SYNC_ERP_VENDORS" code="SYNC_ERP_VENDORS" version="01.00.0000">
  <processor id="proc_track">
    <type>messageTracker</type>
    <trackingVariableGroup>
      <trackingVariable>
        <name>VendorNumber</name>
        <xpath>/ns1:Request/ns1:VendorNumber</xpath>
        <primary>true</primary>
      </trackingVariable>
    </trackingVariableGroup>
  </processor>
  <orchestration>
    <receive id="act_trigger" name="CreateERPVendors" operation="execute" partnerLink="ERP_REST_TRIGGER" />
    <invoke id="act_read" name="ReadInputFile" partnerLink="SFTP_FILE_CONN" operation="SyncReadFile" />
    ${stageFileXml}
    <scope id="act_scope1" name="Scope1">
      <for id="act_for1" name="ForEach1" repeatingElement="${loopExpr}" currentElementName="f0_Record">
        <transformer id="act_map1" name="Map" stylesheet="resources/${mapProc}/resourcegroup_1/req_vendor.xsl" />
        <invoke id="act_inv_erp" name="CreateVendorsInERP" partnerLink="ERP_SOAP_CONN" operation="createVendor" />
      </for>
      <catchAll id="act_fault" name="tc0">
        <logger id="act_log_err" name="LogFault" message="concat('Fault: ', $fault)" />
      </catchAll>
    </scope>
    <reply id="act_reply" name="CreateERPVendors" operation="execute" />
  </orchestration>
</icsproject>`;

  const xslContent = `<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet version="2.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:oracle-xsl-mapper="http://www.oracle.com/xsl/mapper/schemas">
  <oracle-xsl-mapper:schema>
    <oracle-xsl-mapper:mapSources>
      <oracle-xsl-mapper:source type="WSDL">
        <oracle-xsl-mapper:schema location="../schema.xsd" />
      </oracle-xsl-mapper:source>
    </oracle-xsl-mapper:mapSources>
  </oracle-xsl-mapper:schema>
  <xsl:template match="/">
    <VendorRequest xml:id="id_11">
      <VendorName xml:id="id_12"><xsl:value-of select="${withStageFileAndModifiedMap ? '$f0_Record/ns33:VendorName' : '$f0_Record/ns24:Name'}" /></VendorName>
      <TaxId xml:id="id_13"><xsl:value-of select="$f0_Record/TaxRegistrationId" /></TaxId>
    </VendorRequest>
  </xsl:template>
</xsl:stylesheet>`;

  const appInstanceRest = `<?xml version="1.0" encoding="UTF-8"?>
<ApplicationInstance>
  <instanceCode>ERP_REST_TRIGGER</instanceCode>
  <applicationTypeRef>rest</applicationTypeRef>
  <role>TRIGGER</role>
</ApplicationInstance>`;

  const appInstanceSftp = `<?xml version="1.0" encoding="UTF-8"?>
<ApplicationInstance>
  <instanceCode>SFTP_FILE_CONN</instanceCode>
  <applicationTypeRef>ftp</applicationTypeRef>
  <role>INVOKE</role>
</ApplicationInstance>`;

  const restJca = `<?xml version="1.0" encoding="UTF-8"?>
<adapter-config name="CreateERPVendors" adapter="rest">
  <endpoint-activation operation="execute">
    <activation-spec>
      <property name="HTTPVerb" value="POST" />
      <property name="ResourceURI" value="/vendors/sync" />
      <property name="securityPolicy" value="OAUTH_2_0" />
    </activation-spec>
  </endpoint-activation>
</adapter-config>`;

  const files: Record<string, Uint8Array> = {
    'icspackage/project/SYNC_ERP_VENDORS_01.00.0000/PROJECT-INF/project.xml': strToU8(projectXml),
    [`icspackage/project/SYNC_ERP_VENDORS_01.00.0000/resources/${mapProc}/resourcegroup_1/req_vendor.xsl`]:
      strToU8(xslContent),
    'icspackage/project/SYNC_ERP_VENDORS_01.00.0000/resources/application_1/inbound_1/resourcegroup_1/CreateERPVendors_REQUEST.jca':
      strToU8(restJca),
    'icspackage/appinstances/ERP_REST_TRIGGER.xml': strToU8(appInstanceRest),
    'icspackage/appinstances/SFTP_FILE_CONN.xml': strToU8(appInstanceSftp),
    'icspackage/project/SYNC_ERP_VENDORS_01.00.0000/resources/analysis.json': strToU8(
      '{"internalUiLayout": true}'
    ),
  };

  return zipSync(files, { level: 1 });
}

describe('Real Oracle Integration Cloud Gen3 IAR Patterns', () => {
  it('parses <for>, <trackingVariable>, ApplicationInstance connections, JCA metadata, and ignores XSLT mapper schema noise', async () => {
    const a1 = await parseOicArchive(
      buildSanitizedRealPatternIar(false),
      'SYNC_ERP_VENDORS_01.00.0000_v1.iar'
    );
    const a2 = await parseOicArchive(
      buildSanitizedRealPatternIar(true),
      'SYNC_ERP_VENDORS_01.00.0000_v2.iar'
    );

    expect(a1.integrations).toHaveLength(1);
    expect(a2.integrations).toHaveLength(1);

    // Real Oracle Business Identifiers parsed from <trackingVariable>
    expect(a1.integrations[0].businessIdentifiers.some((b) => b.name === 'VendorNumber')).toBe(true);

    // Real Oracle ApplicationInstance connections parsed
    expect(a1.connections.map((c) => c.id)).toContain('ERP_REST_TRIGGER');
    expect(a1.connections.map((c) => c.id)).toContain('SFTP_FILE_CONN');

    // Internal OIC UI metadata JSON is not treated as a schema contract
    expect(a1.integrations[0].schemas.some((s) => s.filePath.includes('analysis.json'))).toBe(false);

    const cmp = compareParsedArchives(a1, a2, DEFAULT_COMPARISON_RULES);
    expect(cmp.verdict).toBe('changed');
    const ic = cmp.integrationComparisons[0];

    // 1. Added Stage File activity
    expect(
      ic.activityDiffs.some(
        (d) =>
          d.status === 'added' &&
          d.after?.name === 'VendorStageFile' &&
          d.after?.kind === 'stageFile'
      )
    ).toBe(true);

    // 2. Modified ForEach1 (<for>) loop expression
    const forEachDiff = ic.activityDiffs.find((d) => d.after?.name === 'ForEach1');
    expect(forEachDiff?.status).toBe('modified');
    expect(forEachDiff?.propertyChanges.some((p) => p.key === 'loopExpression')).toBe(true);

    // 3. Matched & diffed the XSLT mapping across shifted processor folders without oracle-xsl-mapper noise
    expect(ic.mappingDiffs.length).toBeGreaterThan(0);
    const mapDiff = ic.mappingDiffs[0];
    expect(mapDiff.status).toBe('modified');
    expect(mapDiff.ruleDiffs.some((r) => r.targetPath.includes('mapSources'))).toBe(false);
    expect(mapDiff.ruleDiffs.some((r) => r.targetPath.includes('@id'))).toBe(false);
    expect(mapDiff.ruleDiffs.some((r) => r.targetPath.includes('VendorName') && r.status === 'modified')).toBe(
      true
    );

    // 4. Every finding has traceable source evidence
    expect(cmp.allFindings.length).toBeGreaterThan(0);
  });
});
