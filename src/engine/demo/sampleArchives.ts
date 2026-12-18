/**
 * Realistic, Sanitized Oracle Integration Cloud Archive Synthesizer
 * Produces real, valid, standards-compliant .iar and .car ZIP binaries
 * in memory using fflate so users can immediately explore, compare,
 * stress-test (120+ activities), and even download authentic demo archives!
 */

import { strToU8, zipSync } from 'fflate';

export interface DemoScenarioPair {
  id: string;
  title: string;
  subtitle: string;
  format: 'IAR' | 'CAR';
  badge: string;
  beforeFilename: string;
  afterFilename: string;
  buildBefore: () => Uint8Array;
  buildAfter: () => Uint8Array;
}

function packZip(files: Record<string, string | Uint8Array>): Uint8Array {
  const input: Record<string, Uint8Array> = {};
  for (const [k, v] of Object.entries(files)) {
    input[k] = typeof v === 'string' ? strToU8(v) : v;
  }
  return zipSync(input, { level: 6 });
}

// ============================================================================
// Scenario 1: Enterprise Order-to-Cash Sync (IAR v1.0.0 vs IAR v2.1.0)
// Showcases every OIC Gen3 construct + meaningful diffs + export noise filtering
// ============================================================================

function buildOrderSyncV1(): Uint8Array {
  const root = 'icspackage/project/ERP_ORDER_SYNC_01.00.0000';
  const projectXml = `<?xml version="1.0" encoding="UTF-8"?>
<icsproject xmlns="http://xmlns.oracle.com/ics/project" timestamp="2026-03-10T09:14:22Z" createdTime="2026-01-12T08:00:00Z" lastUpdatedTime="2026-03-10T09:14:22Z">
  <projectCode>ERP_ORDER_SYNC</projectCode>
  <projectName>Enterprise Order-to-Cash Sync</projectName>
  <projectVersion>01.00.0000</projectVersion>
  <projectType>App Driven Orchestration</projectType>
  <description>Receives omnichannel sales orders via REST, validates customer credit, transforms payloads to Oracle ERP Cloud, archives audit CSV via Stage File, and synchronizes fulfillment.</description>
  <icsflow>
    <application name="application_10">
      <role>source</role>
      <adapter>
        <name>REST_ORDER_INBOUND</name>
        <type>REST Adapter</type>
        <code>CONN_REST_ORDERS</code>
        <connectionId>CONN_REST_ORDERS</connectionId>
        <endpoint>/ic/api/orders/v1/ingest</endpoint>
        <httpMethod>POST</httpMethod>
        <operation>createSalesOrder</operation>
      </adapter>
    </application>
    <application name="application_21">
      <role>target</role>
      <adapter>
        <name>CRM_CUSTOMER_API</name>
        <type>REST Adapter</type>
        <code>CONN_CRM_REST</code>
        <connectionId>CONN_CRM_REST</connectionId>
        <endpoint>https://crm-dev.example-corp.internal/api/v1/customers</endpoint>
        <httpMethod>GET</httpMethod>
        <operation>getCustomerProfile</operation>
      </adapter>
    </application>
    <application name="application_32">
      <role>target</role>
      <adapter>
        <name>ERP_CLOUD_ORDERS</name>
        <type>Oracle ERP Cloud Adapter</type>
        <code>CONN_ERP_FUSION</code>
        <connectionId>CONN_ERP_FUSION</connectionId>
        <endpoint>https://fa-dev.example-corp.internal/fscmRestApi/resources/11.13.18.05/salesOrdersForOrderHub</endpoint>
        <httpMethod>POST</httpMethod>
        <operation>submitSalesOrder</operation>
      </adapter>
    </application>
    <application name="application_44">
      <role>target</role>
      <adapter>
        <name>ATP_AUDIT_DB</name>
        <type>Oracle ATP Adapter</type>
        <code>CONN_ATP_AUDIT</code>
        <connectionId>CONN_ATP_AUDIT</connectionId>
        <operation>insertOrderAuditRow</operation>
      </adapter>
    </application>
    <application name="application_55">
      <role>target</role>
      <adapter>
        <name>FTP_ARCHIVE_SFTP</name>
        <type>FTP Adapter</type>
        <code>CONN_SFTP_ARCHIVE</code>
        <connectionId>CONN_SFTP_ARCHIVE</connectionId>
        <operation>WriteFile</operation>
      </adapter>
    </application>

    <processor name="processor_42">
      <type>transformer</type>
      <displayName>MapToERPOrder</displayName>
      <resourceRef>${root}/resources/processor_42/resourcegroup_11/req_erp_order.xsl</resourceRef>
    </processor>
    <processor name="processor_58">
      <type>stageFile</type>
      <displayName>StageAuditCSV</displayName>
      <operation>Write</operation>
    </processor>
    <processor name="processor_61">
      <type>javascript</type>
      <displayName>ComputeOrderChecksum</displayName>
      <library>orderUtils.js</library>
      <function>computeOrderChecksum</function>
    </processor>

    <tracking>
      <businessIdentifier name="OrderNumber" primary="true" expression="$TriggerPayload/ns:OrderHeader/ns:OrderNumber"/>
      <businessIdentifier name="CustomerAccount" primary="false" expression="$TriggerPayload/ns:OrderHeader/ns:CustomerCode"/>
    </tracking>

    <variables>
      <variable name="vOrderTotal" type="decimal" scope="global" initialValue="0"/>
      <variable name="vApprovalTier" type="string" scope="global" initialValue="STANDARD"/>
      <variable name="vRetryCount" type="integer" scope="global" initialValue="0"/>
    </variables>

    <orchestration>
      <globalTry xml:id="id_root_1001">
        <receive id="rec_1" xml:id="id_101" name="ReceiveSalesOrder" refUri="application_10" operation="createSalesOrder" httpMethod="POST" endpoint="/ic/api/orders/v1/ingest"/>

        <assign id="asn_1" xml:id="id_102" name="InitOrderVariables">
          <copy to="$vOrderTotal" from="sum($TriggerPayload/ns:Lines/ns:Line/ns:ExtendedAmount)" operation="assign"/>
          <copy to="$vApprovalTier" from="'STANDARD'" operation="assign"/>
        </assign>

        <activityStreamLogger id="log_1" xml:id="id_103" name="LogInboundOrder" message="concat('Received order ', $TriggerPayload/ns:OrderHeader/ns:OrderNumber)"/>

        <javascript id="js_1" xml:id="id_104" name="ComputeOrderChecksum" refUri="processor_61" library="orderUtils.js" function="computeOrderChecksum"/>

        <invoke id="inv_crm" xml:id="id_105" name="EnrichCustomer" refUri="application_21" operation="getCustomerProfile" httpMethod="GET" endpoint="https://crm-dev.example-corp.internal/api/v1/customers"/>

        <invoke id="inv_legacy_hold" xml:id="id_106" name="LegacyCreditCheck" refUri="application_44" operation="checkLegacyCreditHold"/>

        <switch id="sw_tier" xml:id="id_107" name="EvaluateOrderTier">
          <case id="case_high" xml:id="id_108" name="HighValueOrder" condition="$vOrderTotal >= 10000">
            <assign id="asn_high" xml:id="id_109" name="FlagExecutiveApproval">
              <copy to="$vApprovalTier" from="'EXECUTIVE'" operation="assign"/>
            </assign>
            <callIntegration id="call_appr" xml:id="id_110" name="TriggerApprovalWorkflow" targetIntegration="FIN_APPROVAL_FLOW"/>
          </case>
          <otherwise id="case_std" xml:id="id_111" name="StandardAutoApprove">
            <assign id="asn_std" xml:id="id_112" name="FlagStandardTier">
              <copy to="$vApprovalTier" from="'AUTO_APPROVED'" operation="assign"/>
            </assign>
          </otherwise>
        </switch>

        <try id="try_erp" xml:id="id_113" name="ERPSubmissionScope">
          <transformer id="map_erp" xml:id="id_114" name="MapToERPOrder" refUri="processor_42"/>
          <invoke id="inv_erp" xml:id="id_115" name="SubmitToERPCloud" refUri="application_32" operation="submitSalesOrder" httpMethod="POST"/>
          <forEach id="loop_lines" xml:id="id_116" name="IterateOrderLines" repeatingElement="$TriggerPayload/ns:Lines/ns:Line" currentElementName="curLine">
            <invoke id="inv_audit_line" xml:id="id_117" name="WriteLineAuditDB" refUri="application_44" operation="insertOrderAuditRow"/>
          </forEach>
          <catch id="catch_erp" xml:id="id_118" name="HandleERPFault" faultName="ERPServiceFault">
            <activityStreamLogger id="log_err" xml:id="id_119" name="LogERPFault" message="'ERP submission failed: writing recovery audit'"/>
            <invoke id="inv_err_db" xml:id="id_120" name="RecordFailedOrder" refUri="application_44" operation="insertOrderError"/>
          </catch>
        </try>

        <stageFile id="stg_csv" xml:id="id_121" name="StageAuditCSV" refUri="processor_58" operation="Write" fileName="order_audit.csv" directory="/tmp/oic/audit"/>
        <invoke id="inv_sftp" xml:id="id_122" name="ArchiveToSFTP" refUri="application_55" operation="WriteFile"/>
        <reply id="rep_1" xml:id="id_123" name="ReturnOrderResponse" operation="createSalesOrder"/>
      </globalTry>
    </orchestration>
  </icsflow>
</icsproject>`;

  const xslV1 = `<?xml version="1.0" encoding="UTF-8"?>
<!-- Oracle Mapper source schemaLocation="schemas/OrderInbound.xsd" target schemaLocation="schemas/ErpSalesOrder.xsd" -->
<xsl:stylesheet version="2.0"
  xmlns:xsl="http://www.w3.org/1999/XSL/Transform"
  xmlns:orajs0="http://www.oracle.com/XSL/Transform/java/oracle.tip.pc.services.functions.ExtFunc"
  xmlns:nsmpr0="http://example.com/order/inbound"
  xmlns:nstrgmpr0="http://xmlns.oracle.com/apps/scm/doo/salesOrders"
  xmlns:dvm="http://www.oracle.com/XSL/Transform/java/oracle.tip.dvm.LookupValue"
  xmlns:xp20="http://www.oracle.com/XSL/Transform/java/oracle.tip.pc.services.functions.Xpath20">
  <xsl:param name="vApprovalTier"/>
  <xsl:template match="/">
    <nstrgmpr0:SalesOrder>
      <nstrgmpr0:SourceTransactionNumber>
        <xsl:value-of select="/nsmpr0:OrderRequest/nsmpr0:OrderHeader/nsmpr0:OrderNumber"/>
      </nstrgmpr0:SourceTransactionNumber>
      <nstrgmpr0:BusinessUnitName>
        <xsl:value-of select="dvm:lookupValue('icspackage/dvms/ORG_UNIT_MAP.dvm', 'RegionCode', /nsmpr0:OrderRequest/nsmpr0:OrderHeader/nsmpr0:Region, 'ERPBusinessUnit', 'US1 Business Unit')"/>
      </nstrgmpr0:BusinessUnitName>
      <nstrgmpr0:RequestedShipDate>
        <xsl:value-of select="xp20:format-dateTime(/nsmpr0:OrderRequest/nsmpr0:OrderHeader/nsmpr0:RequestedDate, '[Y0001]-[M01]-[D01]')"/>
      </nstrgmpr0:RequestedShipDate>
      <nstrgmpr0:OrderChannel>OMNICHANNEL</nstrgmpr0:OrderChannel>
      <nstrgmpr0:ApprovalStatus>
        <xsl:value-of select="$vApprovalTier"/>
      </nstrgmpr0:ApprovalStatus>
      <nstrgmpr0:LegacyRoutingFlag>
        <xsl:value-of select="/nsmpr0:OrderRequest/nsmpr0:OrderHeader/nsmpr0:LegacyFlag"/>
      </nstrgmpr0:LegacyRoutingFlag>
      <xsl:for-each select="/nsmpr0:OrderRequest/nsmpr0:Lines/nsmpr0:Line">
        <nstrgmpr0:Line>
          <nstrgmpr0:ProductNumber>
            <xsl:value-of select="nsmpr0:Sku"/>
          </nstrgmpr0:ProductNumber>
          <nstrgmpr0:OrderedQuantity>
            <xsl:value-of select="nsmpr0:Quantity"/>
          </nstrgmpr0:OrderedQuantity>
          <nstrgmpr0:NetPrice>
            <xsl:value-of select="nsmpr0:UnitPrice * nsmpr0:Quantity"/>
          </nstrgmpr0:NetPrice>
        </nstrgmpr0:Line>
      </xsl:for-each>
    </nstrgmpr0:SalesOrder>
  </xsl:template>
</xsl:stylesheet>`;

  const propsV1 = `project_code=ERP_ORDER_SYNC
project_name=Enterprise Order-to-Cash Sync
project_version=01.00.0000
modelType=App Driven Orchestration
package_name=com.enterprise.erp.orders
lastUpdatedBy=alex.chen@example.com
lastUpdatedTime=2026-03-10T09:14:22Z`;

  const connErpV1 = `<?xml version="1.0" encoding="UTF-8"?>
<connection id="CONN_ERP_FUSION" name="Oracle ERP Cloud Fusion" adapterType="Oracle ERP Cloud Adapter" role="INVOKE">
  <endpointUrl>https://fa-dev.example-corp.internal/fscmRestApi</endpointUrl>
  <securityPolicy>BASIC_AUTH</securityPolicy>
  <properties>
    <property name="connectionUrl" value="https://fa-dev.example-corp.internal/fscmRestApi"/>
    <property name="readTimeoutSeconds" value="60"/>
    <property name="username" value="oic_erp_svc"/>
  </properties>
</connection>`;

  const connCrmV1 = `<?xml version="1.0" encoding="UTF-8"?>
<connection id="CONN_CRM_REST" name="CRM Customer REST" adapterType="REST Adapter" role="INVOKE">
  <endpointUrl>https://crm-dev.example-corp.internal/api/v1</endpointUrl>
  <securityPolicy>OAUTH_CLIENT_CREDENTIALS</securityPolicy>
  <properties>
    <property name="connectionUrl" value="https://crm-dev.example-corp.internal/api/v1"/>
    <property name="retryCount" value="2"/>
  </properties>
</connection>`;

  const dvmV1 = `<?xml version="1.0" encoding="UTF-8"?>
<dvm name="ORG_UNIT_MAP" xmlns="http://xmlns.oracle.com/dvm">
  <description>Maps Regional Sales Codes to Oracle Fusion ERP Business Units</description>
  <columns>
    <column name="RegionCode"/>
    <column name="ERPBusinessUnit"/>
    <column name="Currency"/>
  </columns>
  <rows>
    <row><cell>NA_WEST</cell><cell>US1 Business Unit</cell><cell>USD</cell></row>
    <row><cell>EMEA_UK</cell><cell>UK1 Business Unit</cell><cell>GBP</cell></row>
    <row><cell>APAC_SG</cell><cell>SG1 Business Unit</cell><cell>SGD</cell></row>
  </rows>
</dvm>`;

  const xsdV1 = `<?xml version="1.0" encoding="UTF-8"?>
<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="http://example.com/order/inbound">
  <xs:element name="OrderRequest" type="OrderRequestType"/>
  <xs:complexType name="OrderRequestType">
    <xs:sequence>
      <xs:element name="OrderNumber" type="xs:string"/>
      <xs:element name="CustomerCode" type="xs:string"/>
      <xs:element name="Region" type="xs:string"/>
      <xs:element name="RequestedDate" type="xs:dateTime"/>
      <xs:element name="LegacyFlag" type="xs:string" minOccurs="0"/>
    </xs:sequence>
  </xs:complexType>
</xs:schema>`;

  const jsLibV1 = `/**
 * OIC Order Utility Library
 */
function computeOrderChecksum(orderNumber, totalAmount) {
  return String(orderNumber) + ':' + Number(totalAmount).toFixed(2);
}

function normalizePostalCode(postal) {
  return String(postal || '').trim().toUpperCase();
}
`;

  return packZip({
    [`${root}/PROJECT-INF/project.xml`]: projectXml,
    [`${root}/ics_project_attributes.properties`]: propsV1,
    [`${root}/resources/processor_42/resourcegroup_11/req_erp_order.xsl`]: xslV1,
    [`${root}/resources/application_10/OrderInbound.xsd`]: xsdV1,
    'icspackage/appinstances/CONN_ERP_FUSION.xml': connErpV1,
    'icspackage/appinstances/CONN_CRM_REST.xml': connCrmV1,
    'icspackage/dvms/ORG_UNIT_MAP.dvm': dvmV1,
    'icspackage/libraries/orderUtils.js': jsLibV1,
  });
}

function buildOrderSyncV2(): Uint8Array {
  const root = 'icspackage/project/ERP_ORDER_SYNC_02.01.0000';
  const projectXml = `<?xml version="1.0" encoding="UTF-8"?>
<icsproject xmlns="http://xmlns.oracle.com/ics/project" timestamp="2026-12-12T16:45:09Z" createdTime="2026-01-12T08:00:00Z" lastUpdatedTime="2026-12-12T16:45:09Z">
  <projectCode>ERP_ORDER_SYNC</projectCode>
  <projectName>Enterprise Order-to-Cash Sync</projectName>
  <projectVersion>02.01.0000</projectVersion>
  <projectType>App Driven Orchestration</projectType>
  <description>Receives omnichannel sales orders via REST, runs parallel credit & inventory checks, validates tax compliance, transforms payloads to Oracle ERP Cloud, archives audit CSV via Stage File, and synchronizes fulfillment.</description>
  <icsflow>
    <application name="application_19">
      <role>source</role>
      <adapter>
        <name>REST_ORDER_INBOUND</name>
        <type>REST Adapter</type>
        <code>CONN_REST_ORDERS</code>
        <connectionId>CONN_REST_ORDERS</connectionId>
        <endpoint>/ic/api/orders/v1/ingest</endpoint>
        <httpMethod>POST</httpMethod>
        <operation>createSalesOrder</operation>
      </adapter>
    </application>
    <application name="application_28">
      <role>target</role>
      <adapter>
        <name>CRM_CUSTOMER_API</name>
        <type>REST Adapter</type>
        <code>CONN_CRM_REST</code>
        <connectionId>CONN_CRM_REST</connectionId>
        <endpoint>https://crm-prod.example-corp.internal/api/v2/customers</endpoint>
        <httpMethod>GET</httpMethod>
        <operation>getCustomerProfile</operation>
      </adapter>
    </application>
    <application name="application_39">
      <role>target</role>
      <adapter>
        <name>ERP_CLOUD_ORDERS</name>
        <type>Oracle ERP Cloud Adapter</type>
        <code>CONN_ERP_FUSION</code>
        <connectionId>CONN_ERP_FUSION</connectionId>
        <endpoint>https://fa-prod.example-corp.internal/fscmRestApi/resources/11.13.18.05/salesOrdersForOrderHub</endpoint>
        <httpMethod>POST</httpMethod>
        <operation>submitSalesOrder</operation>
      </adapter>
    </application>
    <application name="application_47">
      <role>target</role>
      <adapter>
        <name>ATP_AUDIT_DB</name>
        <type>Oracle ATP Adapter</type>
        <code>CONN_ATP_AUDIT</code>
        <connectionId>CONN_ATP_AUDIT</connectionId>
        <operation>insertOrderAuditRow</operation>
      </adapter>
    </application>
    <application name="application_59">
      <role>target</role>
      <adapter>
        <name>FTP_ARCHIVE_SFTP</name>
        <type>FTP Adapter</type>
        <code>CONN_SFTP_ARCHIVE</code>
        <connectionId>CONN_SFTP_ARCHIVE</connectionId>
        <operation>WriteFile</operation>
      </adapter>
    </application>
    <application name="application_63">
      <role>target</role>
      <adapter>
        <name>TAX_ENGINE_REST</name>
        <type>REST Adapter</type>
        <code>CONN_TAX_COMPLIANCE</code>
        <connectionId>CONN_TAX_COMPLIANCE</connectionId>
        <endpoint>https://tax.example-corp.internal/v3/calculate</endpoint>
        <httpMethod>POST</httpMethod>
        <operation>calculateTax</operation>
      </adapter>
    </application>

    <processor name="processor_89">
      <type>transformer</type>
      <displayName>MapToERPOrder</displayName>
      <resourceRef>${root}/resources/processor_89/resourcegroup_34/req_erp_order.xsl</resourceRef>
    </processor>
    <processor name="processor_91">
      <type>stageFile</type>
      <displayName>StageAuditCSV</displayName>
      <operation>Zip</operation>
    </processor>
    <processor name="processor_95">
      <type>javascript</type>
      <displayName>ComputeOrderChecksum</displayName>
      <library>orderUtils.js</library>
      <function>computeOrderChecksum</function>
    </processor>

    <tracking>
      <businessIdentifier name="OrderNumber" primary="true" expression="$TriggerPayload/ns:OrderHeader/ns:OrderNumber"/>
      <businessIdentifier name="CustomerAccount" primary="false" expression="$TriggerPayload/ns:OrderHeader/ns:CustomerCode"/>
      <businessIdentifier name="TaxJurisdiction" primary="false" expression="$TriggerPayload/ns:OrderHeader/ns:TaxCountry"/>
    </tracking>

    <variables>
      <variable name="vOrderTotal" type="decimal" scope="global" initialValue="0"/>
      <variable name="vApprovalTier" type="string" scope="global" initialValue="STANDARD"/>
      <variable name="vTaxAmount" type="decimal" scope="global" initialValue="0"/>
      <variable name="vRetryCount" type="integer" scope="global" initialValue="0"/>
    </variables>

    <orchestration>
      <globalTry xml:id="id_root_9009">
        <receive id="rec_1" xml:id="id_901" name="ReceiveSalesOrder" refUri="application_19" operation="createSalesOrder" httpMethod="POST" endpoint="/ic/api/orders/v1/ingest"/>

        <activityStreamLogger id="log_1" xml:id="id_902" name="LogInboundOrder" message="concat('Received order ', $TriggerPayload/ns:OrderHeader/ns:OrderNumber, ' v2.1')"/>

        <assign id="asn_1" xml:id="id_903" name="InitOrderVariables">
          <copy to="$vOrderTotal" from="sum($TriggerPayload/ns:Lines/ns:Line/ns:ExtendedAmount)" operation="assign"/>
          <copy to="$vApprovalTier" from="'STANDARD'" operation="assign"/>
          <copy to="$vTaxAmount" from="0" operation="assign"/>
        </assign>

        <javascript id="js_1" xml:id="id_904" name="ComputeOrderChecksum" refUri="processor_95" library="orderUtils.js" function="computeOrderChecksum"/>

        <invoke id="inv_crm" xml:id="id_905" name="EnrichCustomerProfile" refUri="application_28" operation="getCustomerProfile" httpMethod="GET" endpoint="https://crm-prod.example-corp.internal/api/v2/customers"/>

        <parallel id="par_checks" xml:id="id_906" name="ParallelRiskAndTaxChecks">
          <branch id="br_tax" xml:id="id_907" name="TaxComplianceBranch">
            <invoke id="inv_tax" xml:id="id_908" name="CalculateOrderTax" refUri="application_63" operation="calculateTax" httpMethod="POST"/>
          </branch>
          <branch id="br_credit" xml:id="id_909" name="RealTimeCreditBranch">
            <callIntegration id="call_credit" xml:id="id_910" name="InvokeCreditScoring" targetIntegration="FIN_CREDIT_SCORE_API"/>
          </branch>
        </parallel>

        <switch id="sw_tier" xml:id="id_911" name="EvaluateOrderTier">
          <case id="case_high" xml:id="id_912" name="HighValueOrder" condition="$vOrderTotal >= 25000">
            <assign id="asn_high" xml:id="id_913" name="FlagExecutiveApproval">
              <copy to="$vApprovalTier" from="'EXECUTIVE_VP'" operation="assign"/>
            </assign>
            <callIntegration id="call_appr" xml:id="id_914" name="TriggerApprovalWorkflow" targetIntegration="FIN_APPROVAL_FLOW"/>
          </case>
          <case id="case_mid" xml:id="id_915" name="MidMarketFastTrack" condition="$vOrderTotal >= 5000 and $vOrderTotal &lt; 25000">
            <assign id="asn_mid" xml:id="id_916" name="FlagManagerTier">
              <copy to="$vApprovalTier" from="'MANAGER_REVIEW'" operation="assign"/>
            </assign>
          </case>
          <otherwise id="case_std" xml:id="id_917" name="StandardAutoApprove">
            <assign id="asn_std" xml:id="id_918" name="FlagStandardTier">
              <copy to="$vApprovalTier" from="'AUTO_APPROVED'" operation="assign"/>
            </assign>
          </otherwise>
        </switch>

        <try id="try_erp" xml:id="id_919" name="ERPSubmissionScope">
          <transformer id="map_erp" xml:id="id_920" name="MapToERPOrder" refUri="processor_89"/>
          <invoke id="inv_erp" xml:id="id_921" name="SubmitToERPCloud" refUri="application_39" operation="submitSalesOrder" httpMethod="POST"/>
          <forEach id="loop_lines" xml:id="id_922" name="IterateOrderLines" repeatingElement="$TriggerPayload/ns:Lines/ns:Line" currentElementName="curLine">
            <invoke id="inv_audit_line" xml:id="id_923" name="WriteLineAuditDB" refUri="application_47" operation="insertOrderAuditRow"/>
          </forEach>
          <catch id="catch_erp" xml:id="id_924" name="HandleERPFault" faultName="ERPServiceFault">
            <activityStreamLogger id="log_err" xml:id="id_925" name="LogERPFault" message="'ERP submission failed: writing recovery audit and alerting Ops'"/>
            <invoke id="inv_err_db" xml:id="id_926" name="RecordFailedOrder" refUri="application_47" operation="insertOrderError"/>
            <notification id="notif_ops" xml:id="id_927" name="AlertIntegrationOps"/>
          </catch>
        </try>

        <stageFile id="stg_csv" xml:id="id_928" name="StageAuditCSV" refUri="processor_91" operation="Zip" fileName="order_audit.zip" directory="/tmp/oic/audit"/>
        <invoke id="inv_sftp" xml:id="id_929" name="ArchiveToSFTP" refUri="application_59" operation="WriteFile"/>
        <reply id="rep_1" xml:id="id_930" name="ReturnOrderResponse" operation="createSalesOrder"/>
      </globalTry>
    </orchestration>
  </icsflow>
</icsproject>`;

  const xslV2 = `<?xml version="1.0" encoding="UTF-8"?>
<!-- Oracle Mapper source schemaLocation="schemas/OrderInbound.xsd" target schemaLocation="schemas/ErpSalesOrder.xsd" -->
<xsl:stylesheet version="2.0"
  xmlns:xsl="http://www.w3.org/1999/XSL/Transform"
  xmlns:orajs2="http://www.oracle.com/XSL/Transform/java/oracle.tip.pc.services.functions.ExtFunc"
  xmlns:nsmpr4="http://example.com/order/inbound"
  xmlns:nstrgmpr2="http://xmlns.oracle.com/apps/scm/doo/salesOrders"
  xmlns:dvm="http://www.oracle.com/XSL/Transform/java/oracle.tip.dvm.LookupValue"
  xmlns:xp20="http://www.oracle.com/XSL/Transform/java/oracle.tip.pc.services.functions.Xpath20">
  <xsl:param name="vApprovalTier"/>
  <xsl:param name="vTaxAmount"/>
  <xsl:template match="/">
    <nstrgmpr2:SalesOrder>
      <nstrgmpr2:SourceTransactionNumber>
        <xsl:value-of select="/nsmpr4:OrderRequest/nsmpr4:OrderHeader/nsmpr4:OrderNumber"/>
      </nstrgmpr2:SourceTransactionNumber>
      <nstrgmpr2:BusinessUnitName>
        <xsl:value-of select="dvm:lookupValue('icspackage/dvms/ORG_UNIT_MAP.dvm', 'RegionCode', /nsmpr4:OrderRequest/nsmpr4:OrderHeader/nsmpr4:Region, 'ERPBusinessUnit', 'GLOBAL_DEFAULT_BU')"/>
      </nstrgmpr2:BusinessUnitName>
      <nstrgmpr2:RequestedShipDate>
        <xsl:value-of select="xp20:format-dateTime(/nsmpr4:OrderRequest/nsmpr4:OrderHeader/nsmpr4:RequestedDate, '[Y0001]-[M01]-[D01]T[H01]:[m01]:[s01]Z')"/>
      </nstrgmpr2:RequestedShipDate>
      <nstrgmpr2:OrderChannel>OMNICHANNEL_V2</nstrgmpr2:OrderChannel>
      <nstrgmpr2:ApprovalStatus>
        <xsl:choose>
          <xsl:when test="$vApprovalTier = 'EXECUTIVE_VP'">HOLD_EXEC_SIGNOFF</xsl:when>
          <xsl:otherwise>
            <xsl:value-of select="$vApprovalTier"/>
          </xsl:otherwise>
        </xsl:choose>
      </nstrgmpr2:ApprovalStatus>
      <nstrgmpr2:EstimatedTaxTotal>
        <xsl:value-of select="$vTaxAmount"/>
      </nstrgmpr2:EstimatedTaxTotal>
      <xsl:for-each select="/nsmpr4:OrderRequest/nsmpr4:Lines/nsmpr4:Line">
        <nstrgmpr2:Line>
          <nstrgmpr2:ProductNumber>
            <xsl:value-of select="nsmpr4:Sku"/>
          </nstrgmpr2:ProductNumber>
          <nstrgmpr2:OrderedQuantity>
            <xsl:value-of select="nsmpr4:Quantity"/>
          </nstrgmpr2:OrderedQuantity>
          <nstrgmpr2:NetPrice>
            <xsl:value-of select="(nsmpr4:UnitPrice * nsmpr4:Quantity) - nsmpr4:DiscountAmount"/>
          </nstrgmpr2:NetPrice>
        </nstrgmpr2:Line>
      </xsl:for-each>
    </nstrgmpr2:SalesOrder>
  </xsl:template>
</xsl:stylesheet>`;

  const propsV2 = `project_code=ERP_ORDER_SYNC
project_name=Enterprise Order-to-Cash Sync
project_version=02.01.0000
modelType=App Driven Orchestration
package_name=com.enterprise.erp.orders
lastUpdatedBy=priya.nair@example.com
lastUpdatedTime=2026-12-12T16:45:09Z`;

  const connErpV2 = `<?xml version="1.0" encoding="UTF-8"?>
<connection id="CONN_ERP_FUSION" name="Oracle ERP Cloud Fusion" adapterType="Oracle ERP Cloud Adapter" role="INVOKE">
  <endpointUrl>https://fa-prod.example-corp.internal/fscmRestApi</endpointUrl>
  <securityPolicy>OAUTH_JWT_USER_ASSERTION</securityPolicy>
  <properties>
    <property name="connectionUrl" value="https://fa-prod.example-corp.internal/fscmRestApi"/>
    <property name="readTimeoutSeconds" value="120"/>
    <property name="username" value="oic_erp_prod_svc"/>
  </properties>
</connection>`;

  const connCrmV2 = `<?xml version="1.0" encoding="UTF-8"?>
<connection id="CONN_CRM_REST" name="CRM Customer REST" adapterType="REST Adapter" role="INVOKE">
  <endpointUrl>https://crm-prod.example-corp.internal/api/v2</endpointUrl>
  <securityPolicy>OAUTH_CLIENT_CREDENTIALS</securityPolicy>
  <properties>
    <property name="connectionUrl" value="https://crm-prod.example-corp.internal/api/v2"/>
    <property name="retryCount" value="3"/>
  </properties>
</connection>`;

  const connTaxV2 = `<?xml version="1.0" encoding="UTF-8"?>
<connection id="CONN_TAX_COMPLIANCE" name="Enterprise Tax Engine REST" adapterType="REST Adapter" role="INVOKE">
  <endpointUrl>https://tax.example-corp.internal/v3</endpointUrl>
  <securityPolicy>OAUTH_CLIENT_CREDENTIALS</securityPolicy>
  <properties>
    <property name="connectionUrl" value="https://tax.example-corp.internal/v3"/>
  </properties>
</connection>`;

  const dvmV2 = `<?xml version="1.0" encoding="UTF-8"?>
<dvm name="ORG_UNIT_MAP" xmlns="http://xmlns.oracle.com/dvm">
  <description>Maps Regional Sales Codes to Oracle Fusion ERP Business Units</description>
  <columns>
    <column name="RegionCode"/>
    <column name="ERPBusinessUnit"/>
    <column name="Currency"/>
  </columns>
  <rows>
    <row><cell>NA_WEST</cell><cell>US1 Business Unit</cell><cell>USD</cell></row>
    <row><cell>EMEA_UK</cell><cell>UK2 Enterprise BU</cell><cell>GBP</cell></row>
    <row><cell>APAC_SG</cell><cell>SG1 Business Unit</cell><cell>SGD</cell></row>
    <row><cell>LATAM_BR</cell><cell>BR1 Business Unit</cell><cell>BRL</cell></row>
  </rows>
</dvm>`;

  const xsdV2 = `<?xml version="1.0" encoding="UTF-8"?>
<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="http://example.com/order/inbound">
  <xs:element name="OrderRequest" type="OrderRequestType"/>
  <xs:complexType name="OrderRequestType">
    <xs:sequence>
      <xs:element name="OrderNumber" type="xs:string"/>
      <xs:element name="CustomerCode" type="xs:string"/>
      <xs:element name="Region" type="xs:string"/>
      <xs:element name="RequestedDate" type="xs:dateTime"/>
      <xs:element name="TaxCountry" type="xs:string"/>
      <xs:element name="DiscountAmount" type="xs:decimal" minOccurs="0"/>
    </xs:sequence>
  </xs:complexType>
</xs:schema>`;

  const jsLibV2 = `/**
 * OIC Order Utility Library v2
 */
function computeOrderChecksum(orderNumber, totalAmount) {
  return String(orderNumber) + ':' + Number(totalAmount).toFixed(2);
}

function normalizePostalCode(postal) {
  return String(postal || '').trim().toUpperCase();
}

function formatTaxJurisdiction(country, state) {
  return (country || 'US').toUpperCase() + '-' + (state || 'GEN').toUpperCase();
}
`;

  return packZip({
    [`${root}/PROJECT-INF/project.xml`]: projectXml,
    [`${root}/ics_project_attributes.properties`]: propsV2,
    [`${root}/resources/processor_89/resourcegroup_34/req_erp_order.xsl`]: xslV2,
    [`${root}/resources/application_19/OrderInbound.xsd`]: xsdV2,
    'icspackage/appinstances/CONN_ERP_FUSION.xml': connErpV2,
    'icspackage/appinstances/CONN_CRM_REST.xml': connCrmV2,
    'icspackage/appinstances/CONN_TAX_COMPLIANCE.xml': connTaxV2,
    'icspackage/dvms/ORG_UNIT_MAP.dvm': dvmV2,
    'icspackage/libraries/orderUtils.js': jsLibV2,
  });
}

// ============================================================================
// Scenario 2: OIC Gen3 Project Archive (CAR DEV vs PROD Environment Drift)
// Contains project.json + 2 nested .iar integrations + shared connections + DVMs
// ============================================================================

function buildFinanceProjectCar(env: 'DEV' | 'PROD'): Uint8Array {
  const isProd = env === 'PROD';
  const hostSuffix = isProd ? 'prod' : 'dev';

  const invoiceIngestXml = `<?xml version="1.0" encoding="UTF-8"?>
<icsproject xmlns="http://xmlns.oracle.com/ics/project" timestamp="2026-12-01T10:00:00Z">
  <projectCode>FIN_AP_INVOICE_INGEST</projectCode>
  <projectName>AP Invoice Batch Ingestion</projectName>
  <projectVersion>${isProd ? '01.04.0000' : '01.03.0000'}</projectVersion>
  <projectType>Scheduled Orchestration</projectType>
  <icsflow>
    <application name="application_1">
      <role>target</role>
      <adapter>
        <name>SFTP_AP_DROPBOX</name>
        <type>FTP Adapter</type>
        <code>CONN_FIN_SFTP</code>
        <connectionId>CONN_FIN_SFTP</connectionId>
        <operation>ListFiles</operation>
      </adapter>
    </application>
    <application name="application_2">
      <role>target</role>
      <adapter>
        <name>ERP_PAYABLES</name>
        <type>Oracle ERP Cloud Adapter</type>
        <code>CONN_ERP_PAYABLES</code>
        <connectionId>CONN_ERP_PAYABLES</connectionId>
        <endpoint>https://fa-${hostSuffix}.example-corp.internal/fscmRestApi/invoices</endpoint>
        <httpMethod>POST</httpMethod>
        <operation>importPayablesInvoice</operation>
      </adapter>
    </application>
    <orchestration>
      <globalTry>
        <scheduleTrigger id="tr_1" name="HourlyAPSchedule"/>
        <invoke id="inv_1" name="ListInvoiceFiles" refUri="application_1" operation="ListFiles"/>
        <forEach id="fe_1" name="ProcessEachInvoiceFile" repeatingElement="$ListFilesResponse/File" currentElementName="curFile">
          <stageFile id="sf_1" name="ReadInvoiceCSV" operation="Read" fileName="$curFile/filename"/>
          <invoke id="inv_2" name="ImportIntoERPPayables" refUri="application_2" operation="importPayablesInvoice"/>
          ${isProd ? '<callIntegration id="ci_1" name="NotifyTreasuryReconcile" targetIntegration="FIN_TREASURY_RECON"/>' : ''}
        </forEach>
      </globalTry>
    </orchestration>
  </icsflow>
</icsproject>`;

  const treasuryReconXml = `<?xml version="1.0" encoding="UTF-8"?>
<icsproject xmlns="http://xmlns.oracle.com/ics/project">
  <projectCode>FIN_TREASURY_RECON</projectCode>
  <projectName>Treasury Settlement Reconciliation</projectName>
  <projectVersion>01.00.0000</projectVersion>
  <projectType>App Driven Orchestration</projectType>
  <icsflow>
    <application name="application_1">
      <role>source</role>
      <adapter>
        <name>REST_RECON_TRIGGER</name>
        <type>REST Adapter</type>
        <code>CONN_FIN_REST</code>
        <connectionId>CONN_FIN_REST</connectionId>
        <endpoint>/ic/api/finance/v1/reconcile</endpoint>
        <httpMethod>POST</httpMethod>
        <operation>reconcileBatch</operation>
      </adapter>
    </application>
    <application name="application_2">
      <role>target</role>
      <adapter>
        <name>ERP_PAYABLES</name>
        <type>Oracle ERP Cloud Adapter</type>
        <code>CONN_ERP_PAYABLES</code>
        <connectionId>CONN_ERP_PAYABLES</connectionId>
        <operation>postJournalEntry</operation>
      </adapter>
    </application>
    <orchestration>
      <globalTry>
        <receive id="r1" name="ReceiveReconRequest" refUri="application_1" endpoint="/ic/api/finance/v1/reconcile" httpMethod="POST"/>
        <invoke id="i1" name="PostGLJournal" refUri="application_2" operation="postJournalEntry"/>
        <reply id="rep1" name="ReturnReconAck"/>
      </globalTry>
    </orchestration>
  </icsflow>
</icsproject>`;

  const nestedIar1 = packZip({
    'icspackage/project/FIN_AP_INVOICE_INGEST/PROJECT-INF/project.xml': invoiceIngestXml,
    'icspackage/project/FIN_AP_INVOICE_INGEST/ics_project_attributes.properties': `project_code=FIN_AP_INVOICE_INGEST\nproject_name=AP Invoice Batch Ingestion\nproject_version=${isProd ? '01.04.0000' : '01.03.0000'}\nmodelType=Scheduled Orchestration`,
  });

  const nestedIar2 = packZip({
    'icspackage/project/FIN_TREASURY_RECON/PROJECT-INF/project.xml': treasuryReconXml,
    'icspackage/project/FIN_TREASURY_RECON/ics_project_attributes.properties': `project_code=FIN_TREASURY_RECON\nproject_name=Treasury Settlement Reconciliation\nproject_version=01.00.0000\nmodelType=App Driven Orchestration`,
  });

  const projectJson = JSON.stringify(
    {
      code: 'FIN_CORE_PROJECT',
      name: 'Enterprise Finance Automation (Gen3 Project)',
      version: isProd ? '2.4.0' : '2.3.0',
      description: 'OIC Gen3 Project bundling AP Invoice Ingestion and Treasury Reconciliation.',
      owner: 'fin-platform-eng@example.com',
      deployments: [
        {
          name: `${env}_RELEASE`,
          integrations: ['FIN_AP_INVOICE_INGEST', 'FIN_TREASURY_RECON'],
        },
      ],
    },
    null,
    2
  );

  const connErpJson = JSON.stringify(
    {
      id: 'CONN_ERP_PAYABLES',
      name: 'Fusion ERP Payables',
      adapterType: { name: 'erp', displayName: 'Oracle ERP Cloud Adapter' },
      role: 'INVOKE',
      securityPolicy: isProd ? 'OAUTH_CLIENT_CREDENTIALS' : 'BASIC_AUTH',
      connectionProperties: [
        {
          propertyName: 'connectionUrl',
          propertyValue: `https://fa-${hostSuffix}.example-corp.internal/fscmRestApi`,
        },
        { propertyName: 'batchSize', propertyValue: isProd ? '500' : '50' },
      ],
    },
    null,
    2
  );

  const connSftpJson = JSON.stringify(
    {
      id: 'CONN_FIN_SFTP',
      name: 'Finance SFTP Dropbox',
      adapterType: { name: 'ftp', displayName: 'FTP Adapter' },
      role: 'INVOKE',
      securityPolicy: 'SSH_KEY',
      connectionProperties: [
        { propertyName: 'host', propertyValue: `sftp-${hostSuffix}.example-corp.internal` },
        { propertyName: 'port', propertyValue: '22' },
      ],
    },
    null,
    2
  );

  return packZip({
    'project.json': projectJson,
    'integrations/FIN_AP_INVOICE_INGEST.iar': nestedIar1,
    'integrations/FIN_TREASURY_RECON.iar': nestedIar2,
    'connections/CONN_ERP_PAYABLES.json': connErpJson,
    'connections/CONN_FIN_SFTP.json': connSftpJson,
    'lookups/GL_ACCOUNT_MAP.dvm': `<?xml version="1.0" encoding="UTF-8"?>
<dvm name="GL_ACCOUNT_MAP"><columns><column name="CostCenter"/><column name="GLSegment"/></columns>
<rows>
  <row><cell>CC_100</cell><cell>${isProd ? '4100-PROD' : '4100-DEV'}</cell></row>
  <row><cell>CC_200</cell><cell>5200-OPS</cell></row>
</rows></dvm>`,
  });
}

// ============================================================================
// Scenario 3: Large-Scale Enterprise Stress Fixture (120+ Activities)
// Validates ELK layout, semantic zoom, scope collapse, and smooth 60fps canvas
// ============================================================================

export function buildLargeScaleArchive(variant: 'v1' | 'v2'): Uint8Array {
  const scopes: string[] = [];
  const totalScopes = 14;
  for (let s = 1; s <= totalScopes; s++) {
    const extraStep =
      variant === 'v2' && (s === 4 || s === 9)
        ? `<invoke id="inv_extra_${s}" name="ValidateComplianceStage_${s}" refUri="application_2" operation="validateStage${s}"/>`
        : '';
    const condExpr =
      variant === 'v2' && s === 6
        ? `$batchCount > 250`
        : `$batchCount > 100`;

    scopes.push(`
      <try id="try_s${s}" name="Stage_${s}_ProcessingScope">
        <assign id="asn_s${s}" name="PrepareStage${s}Context">
          <copy to="$stageIndex" from="${s}" operation="assign"/>
        </assign>
        <transformer id="map_s${s}" name="MapStage${s}Payload"/>
        <invoke id="inv_s${s}_a" name="SyncSubsystem_${s}A" refUri="application_2" operation="syncA_${s}"/>
        <switch id="sw_s${s}" name="RouteStage${s}">
          <case id="c_s${s}_1" name="BulkRoute_${s}" condition="${condExpr}">
            <invoke id="inv_s${s}_b" name="BulkDispatch_${s}" refUri="application_2" operation="bulk_${s}"/>
            ${extraStep}
          </case>
          <otherwise id="o_s${s}" name="DirectRoute_${s}">
            <activityStreamLogger id="log_s${s}" name="LogStage${s}Direct" message="'Direct route'"/>
          </otherwise>
        </switch>
        <catchAll id="ca_s${s}" name="RecoverStage${s}">
          <activityStreamLogger id="log_err_s${s}" name="LogStage${s}Error" message="'Recovered fault'"/>
        </catchAll>
      </try>`);
  }

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<icsproject xmlns="http://xmlns.oracle.com/ics/project">
  <projectCode>SCM_GLOBAL_HUB_ORCH</projectCode>
  <projectName>Global Supply Chain Master Orchestration (125+ Activities)</projectName>
  <projectVersion>${variant === 'v1' ? '01.00.0000' : '01.05.0000'}</projectVersion>
  <projectType>App Driven Orchestration</projectType>
  <icsflow>
    <application name="application_1">
      <role>source</role>
      <adapter><name>REST_SCM_HUB</name><type>REST Adapter</type><code>CONN_SCM_REST</code><connectionId>CONN_SCM_REST</connectionId><endpoint>/ic/api/scm/v1/dispatch</endpoint><httpMethod>POST</httpMethod></adapter>
    </application>
    <application name="application_2">
      <role>target</role>
      <adapter><name>ERP_SCM_CLOUD</name><type>Oracle ERP Cloud Adapter</type><code>CONN_ERP_SCM</code><connectionId>CONN_ERP_SCM</connectionId></adapter>
    </application>
    <orchestration>
      <globalTry>
        <receive id="rec_hub" name="ReceiveSupplyChainEvent" refUri="application_1" endpoint="/ic/api/scm/v1/dispatch" httpMethod="POST"/>
        ${scopes.join('\n')}
        <reply id="rep_hub" name="ReturnOrchestrationSummary"/>
      </globalTry>
    </orchestration>
  </icsflow>
</icsproject>`;

  return packZip({
    'icspackage/project/SCM_GLOBAL_HUB_ORCH/PROJECT-INF/project.xml': xml,
    'icspackage/project/SCM_GLOBAL_HUB_ORCH/ics_project_attributes.properties': `project_code=SCM_GLOBAL_HUB_ORCH\nproject_name=Global Supply Chain Master Orchestration\nproject_version=${variant === 'v1' ? '01.00.0000' : '01.05.0000'}`,
  });
}

export const DEMO_SCENARIOS: DemoScenarioPair[] = [
  {
    id: 'order-to-cash-iar',
    title: 'Enterprise Order-to-Cash Sync',
    subtitle:
      'IAR v1.0.0 vs v2.1.0 · Parallel risk/tax checks, modified switch thresholds, XSLT/DVM mapping shifts, renamed & removed steps, plus filtered OIC export noise.',
    format: 'IAR',
    badge: 'IAR · 30+ Activities',
    beforeFilename: 'ERP_ORDER_SYNC_01.00.0000.iar',
    afterFilename: 'ERP_ORDER_SYNC_02.01.0000.iar',
    buildBefore: buildOrderSyncV1,
    buildAfter: buildOrderSyncV2,
  },
  {
    id: 'finance-gen3-car',
    title: 'OIC Gen3 Finance Project (DEV vs PROD)',
    subtitle:
      'CAR Project Archive · Multi-integration drift across nested IARs, shared JSON connections, security policy upgrade, and GL lookup changes.',
    format: 'CAR',
    badge: 'CAR · Gen3 Project',
    beforeFilename: 'FIN_CORE_PROJECT_DEV.car',
    afterFilename: 'FIN_CORE_PROJECT_PROD.car',
    buildBefore: () => buildFinanceProjectCar('DEV'),
    buildAfter: () => buildFinanceProjectCar('PROD'),
  },
  {
    id: 'supply-chain-stress',
    title: 'Global Supply Chain Hub (Scale Benchmark)',
    subtitle:
      '125+ activities across 14 nested Try/Switch/Fault scopes · Tests ELK hierarchical layout, collapsible scopes, semantic zoom, and instant search.',
    format: 'IAR',
    badge: 'IAR · 125+ Nodes',
    beforeFilename: 'SCM_GLOBAL_HUB_01.00.0000.iar',
    afterFilename: 'SCM_GLOBAL_HUB_01.05.0000.iar',
    buildBefore: () => buildLargeScaleArchive('v1'),
    buildAfter: () => buildLargeScaleArchive('v2'),
  },
];
