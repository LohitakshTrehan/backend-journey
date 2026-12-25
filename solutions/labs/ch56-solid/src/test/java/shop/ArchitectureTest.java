package shop;

import static com.tngtech.archunit.core.domain.JavaClass.Predicates.INTERFACES;
import static com.tngtech.archunit.core.domain.JavaClass.Predicates.equivalentTo;
import static com.tngtech.archunit.core.domain.JavaClass.Predicates.resideInAPackage;
import static com.tngtech.archunit.core.domain.JavaClass.Predicates.resideInAnyPackage;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.classes;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses;
import static com.tngtech.archunit.library.dependencies.SlicesRuleDefinition.slices;

import java.util.ArrayList;
import java.util.List;

import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.core.importer.ImportOption;
import com.tngtech.archunit.lang.ArchRule;
import com.tngtech.archunit.lang.CompositeArchRule;

import org.junit.jupiter.api.Test;

import shop.checkout.Notifier;
import shop.checkout.OrderRepository;
import shop.pricing.DiscountRule;
import shop.shipping.ShippingPolicy;
import shop.tax.TaxRule;

/** Step 3: the design's dependencies, checked on the compiled classes (tests left out). */
class ArchitectureTest {

    private static final JavaClasses SHOP = new ClassFileImporter()
        .withImportOption(ImportOption.Predefined.DO_NOT_INCLUDE_TESTS)
        .importPackages("shop");

    @Test
    void eachKindOfRuleStandsAlone() {
        String[] kinds = {"shop.pricing..", "shop.tax..", "shop.shipping.."};
        for (String kind : kinds) {
            List<String> others = new ArrayList<>(List.of("shop.store..", "shop.notify..", "shop.checkout..", "shop.legacy.."));
            for (String other : kinds) {
                if (!other.equals(kind)) {
                    others.add(other);
                }
            }
            noClasses().that().resideInAPackage(kind)
                .should().dependOnClassesThat().resideInAnyPackage(others.toArray(String[]::new))
                .check(SHOP);
        }
    }

    @Test
    void checkoutSeesTheRulesOnlyThroughInterfaces() {
        classes().that().resideInAPackage("shop.checkout..")
            .should().onlyDependOnClassesThat(
                resideInAnyPackage("java..", "shop.model..", "shop.checkout..")
                    .or(INTERFACES.and(resideInAnyPackage("shop.pricing..", "shop.tax..", "shop.shipping.."))))
            .check(SHOP);
    }

    @Test
    void eachImplementationLivesWithItsKind() {
        CompositeArchRule.of(implementationsOf(DiscountRule.class, "shop.pricing.."))
            .and(implementationsOf(TaxRule.class, "shop.tax.."))
            .and(implementationsOf(ShippingPolicy.class, "shop.shipping.."))
            .and(implementationsOf(OrderRepository.class, "shop.store.."))
            .and(implementationsOf(Notifier.class, "shop.notify.."))
            .check(SHOP);
    }

    @Test
    void onlyTheShopNamesConcreteClasses() {
        for (String layer : new String[] {"shop.pricing..", "shop.tax..", "shop.shipping..", "shop.store..", "shop.notify.."}) {
            classes().that().resideInAPackage(layer).and().areNotInterfaces()
                .should().onlyHaveDependentClassesThat(resideInAPackage(layer).or(equivalentTo(Shop.class)))
                .check(SHOP);
        }
    }

    @Test
    void thePackagesHaveNoCycles() {
        slices().matching("shop.(*)..").should().beFreeOfCycles().check(SHOP);
        // The slices leave out the root package, so a cycle through Shop needs its own rule.
        noClasses().that().resideOutsideOfPackage("shop").should().dependOnClassesThat().belongToAnyOf(Shop.class)
            .check(SHOP);
    }

    @Test
    void theNewDesignLeavesTheLegacyCodeAlone() {
        noClasses().that().resideOutsideOfPackage("shop.legacy..")
            .should().dependOnClassesThat().resideInAPackage("shop.legacy..")
            .check(SHOP);
    }

    private static ArchRule implementationsOf(Class<?> type, String home) {
        return classes().that().implement(type).and().areNotInterfaces().should().resideInAPackage(home);
    }

}
